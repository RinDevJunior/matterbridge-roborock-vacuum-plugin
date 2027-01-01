# Changelog

All notable changes to this project will be documented in this file.

---

## [1.3.0-rc02] - 2027-01-01

### Added

- **Vacuum dropdown in the settings popup** — You now choose your vacuums by name from a dropdown with checkboxes.

### Changed

- **Saved vacuum choices** — Your saved choices still work, old DUIDs show as the vacuum name, and a saved vacuum that is not in your account shows as unknown and can be unticked.
- **Before login** — A short note is shown instead of the dropdown until you log in and restart Matterbridge.
- **No typing of IDs** — You can no longer type a vacuum ID by hand in the popup.
- **README** — The README has a new layout and a full quick start guide.
- **Q10 series** — The Q10 series is now listed as partially supported.

### Fixed

- **Package license** — The package now says Apache-2.0 instead of MIT, to match the `LICENSE` file.

### Updated Dependencies

- `axios`, `mqtt`, `nodemailer`, `protobufjs` and `semver` minimum versions raised, so new installs do not accept releases with known security issues.
- `@stylistic/eslint-plugin`, `@types/node`, `@types/semver`, `jscpd`, `oxlint`, `prettier` and `rimraf` updated.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.3.0-rc01] - 2026-12-31

### Updated Dependencies

- **`binary-parser` upgraded from 2.3.0 to 3.0.0** — The library used to read robot network messages is now ES module only. No change in behavior.
- `eslint-plugin-simple-import-sort` and `jscpd` updated to latest versions.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0] - 2026-12-31

This release includes all changes from 1.2.0-rc01..rc12, compared with 1.1.9.

### Added

- **Roborock P30 Pro support** — The P30 Pro (`roborock.vacuum.a306`) and dock type 49 are now recognized, and the Q8 Max Pro Plus Gen 2 (`roborock.vacuum.ss09`) is added to the known models but not yet tested on a real robot.
- **Filter life in your Home app** — V1 and Q10 devices can report filter life with warnings and a reset command (V1 is opt-in through `enableFilterMonitoring`, default off).
- **Persist cleaning state (experimental)** — An opt-in setting for V1 models keeps room progress across a plugin or Matterbridge restart while the robot is still cleaning.
- **Opt-in reachability** — A silent robot can be marked as unreachable until it answers again (`enableReachability`, default off).
- **Estimated finish time for B01/Q10** — The optional estimated finish time now also works for B01/Q10 devices.
- **Easier setup on the settings page** — Pick your vacuums from a list, request and verify the login code, log in again, clear storage and send a test email with buttons.
- **More mode names** — Additional mop water flow levels, mop route and water slide codes are recognized instead of falling back to Medium or Standard.
- **`consumable` CLI command** — A read-only command shows the state of device consumables.

### Changed

- **Minimum Matterbridge raised to 3.11.8** — Upgrade before installing this release with `npm install -g matterbridge@3.11.8`.
- **Node.js versions** — Node.js 22 (22.13 or newer), 24 and 26 are now supported.
- **SMTP username must be an email address** — Email notifications use it as the sender.
- **New settings layout** — Settings are regrouped with shorter help texts, passwords are hidden, and old configs are updated automatically at startup.
- **Settings removed** — "Enable advanced features", "Force Authentication", "Clear Storage On Startup" and the verification code field are gone; a feature that was off stays off, a switch that was on runs one last time (Clear Storage On Startup only with advanced features on), and a saved code still works.
- **Downgrading** — An older version reads a copy of your settings kept in the old layout, so the SMTP password is stored twice in the config file in plain text; if you edit that file by hand, restart Matterbridge and save from the settings page before downgrading, and note that changes made in the older version are ignored after you upgrade again.
- **Stricter settings** — Refresh Interval is at least 30 seconds and SMTP Port, Vendor Id and Product Id must be 1 to 65535; saved values out of range are corrected with a warning.
- **No test email at startup** — Real alert emails are unchanged.
- **Smaller npm package** — The package ships only the files it needs.

### Fixed

- **Cleaning progress** — Room progress is reset on Start, kept when resuming and after a finished clean, finalized at the end of a run, and no longer reset by a repeated room selection.
- **Room skipping and scheduled cleans** — Skipping a room that is not being cleaned is rejected, and a scheduled clean no longer hangs and blocks later room selections.
- **B01/Q10 current room** — The current room is now shown while B01/Q10 vacuums clean.
- **Off-peak charging state** — The robot is reported as not charging while it waits for off-peak charging.
- **Login messages** — A wrong login code is no longer reported as expired.
- **Stability and logging** — Fixed a B01 local network client leak and unnamed rooms showing as "Unknown Room", stopped repeated log lines, and command errors are now logged.

### Updated Dependencies

- `nodemailer` 11 and other dependencies with known vulnerabilities updated to latest versions.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc12] - 2026-12-31

### Fixed

- **Vacuum listed twice** — The Matterbridge devices page no longer shows the same vacuum twice. "Only use these vacuums" accepts both the serial number and the DUID, so saved selections keep working.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc11] - 2026-12-31

### Security

- **Dependency security updates** — Updated dependencies with known vulnerabilities, including `nodemailer` 11. Email notifications now require the SMTP username to be an email address, as it is used as the sender.

### Changed

- **New settings sections** — Settings are now grouped into Roborock account, Your vacuums, Features in your Home app, Cleaning modes, Model name in your Home app, Email notifications, Advanced and experimental, and Troubleshooting.
- **"Enable advanced features" switch removed** — Saved values are carried over at the first start; a feature that was off stays off.
- **Passwords masked** — The Roborock password and the SMTP password are hidden on the settings page.
- **Downgrading** — An older version now reads your settings. The plugin keeps a copy in the old layout and updates it when settings are saved. If you edit the config file by hand, restart Matterbridge, then save from the settings page before you downgrade. The SMTP password is therefore stored twice in the config file, in plain text. Changes made while running the older version are ignored after you upgrade again, and replaced the next time you save settings.
- **Home app wording** — The settings page now says "your Home app" instead of naming one app.
- **Smaller npm package** — The package now ships only the files it needs, without compiled tests or logs.

### Fixed

- **Emptied lists stay empty** — Vacuum filter and model name lists that you emptied no longer come back if `configVersion` is lost.
- **Progress after skipping a room** — Progress updates after skipping a room (`skipArea`) are no longer missed.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc10] - 2026-12-26

### Added

- **Q10 filter-life reporting** — Q10 devices now report filter life to Apple Home (#199).
- **White list picker** — Pick your vacuums from a list instead of typing their IDs; the list fills after the first successful login and restart (#204).
- **SEND CODE and VERIFY buttons** — Request an email login code and log in from the settings page, with a clear success or error message (#204).
- **RE-LOGIN and CLEAR STORAGE buttons** — Delete the saved login, or all plugin data and its devices, once and only when you press the button (#204).
- **SEND TEST EMAIL button** — Checks your email settings with the values on the page, before you save them (#204).
- **Automatic config updates** — Old configs are updated step by step at startup, tracked by the hidden `configVersion` setting (#204).
- **Q8 Max Pro Plus Gen 2 model code** — `roborock.vacuum.ss09` is added to the known models; it has not been tested on a real robot (#204).

### Changed

- **Minimum Matterbridge raised to 3.11.8** — You may need to run `npm install -g matterbridge@3.11.8` (#198, #204).
- **Force Authentication and Clear Storage On Startup removed** — If one of these switches was on, its action runs one last time at the first start (Clear Storage On Startup only with Advanced Features on); use **RE-LOGIN** and **CLEAR STORAGE** from then on (#204).
- **Verification Code field removed from settings** — Log in with **SEND CODE** and **VERIFY**; a code already saved in your config still works (#204).
- **No test email at startup** — The plugin no longer sends a test email at every start; real alert emails are unchanged (#204).
- **Stricter settings** — Refresh Interval is at least 30 seconds, and SMTP Port, Vendor Id and Product Id must be 1 to 65535; saved values out of range are corrected at startup with a warning (#204).
- **Tidier settings page** — Related settings are grouped, options show under their switch (including Reachability Delay), and help texts are shorter; setting names and saved values are unchanged (#204).

### Fixed

- **Wrong login code message** — A wrong code now says it is wrong instead of "expired" (#204).
- **Repeated log lines** — Unchanged vacuum error states and room progress no longer log "Update endpoint" every time (#204).

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc09] - 2026-10-23

### Added

- **Roborock P30 Pro support** — The P30 Pro (`roborock.vacuum.a306`) and dock type 49 are now recognized (#193).
- **Opt-in reachability** — New options `enableReachability` (default `false`) and `reachabilityDelaySeconds` (default 600, minimum 120) mark a silent robot as unreachable in Matter and restore it as soon as it answers (#193).
- **New mode names** — `MopWaterFlow` Min, Max, Extreme and SmartWater, `MopRoute` DeepPlusCn and a `WaterSlideCode` enum now resolve from the config instead of falling back to Medium or Standard (#193).

### Changed

- **User agreement version at login** — Login reads the latest agreement version from the API and falls back to 14/0 on any failure; login codes 3006 and 3009 give readable errors (#193).
- **Water slide codes** — Codes 225, 235 and 245 are read as Low, Medium and High; nothing sent to the robot changes (#193).
- **CI Node versions** — The tested Node versions now match Matterbridge (22, 24, 26) (#195).
- **Docs** — Added pull request and commit message templates (#194).

### Fixed

- **Off-peak charging state** — `IsNotCharging` is reported while off-peak charging is waiting (#193).
- **Service Area progress** — A repeated SelectAreas with the same rooms during a clean, and an Idle status within 30 s of Start, no longer reset the progress (#193).

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc08] - 2026-10-18

### Added

- **Release announcements on merged PRs** — After a successful npm publish, a new `announce-release` job comments on each PR merged since the previous release ("Released in <version>, published to npm tag dev|latest"); publish jobs now only run on the release event (#186).
- **Command sender logging** — Each Matterbridge command now logs its sender (fabric, peer node, session) at info level, which helps identify the controller that sent it (#187).
- **`consumable` CLI command** — New read-only CLI command to inspect device consumables (#187).

### Changed

- **Internal cleanups** — Removed a dead branch, split the MQTT interval constant, added codecov config and set the coverage minimum to 99/99/97/99 (#187).
- **Docs and wiki** — Documentation and wiki updates (#187, #188).

### Fixed

- **Nameless rooms in supported areas** — `getSupportedAreas` could show "Unknown Room N" for a nameless room (#187).
- **LZ4 map decompressor** — Now throws a clear error on truncated input instead of failing obscurely (#187).

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc07] - 2026-10-17

### Changed

- **Minimum Matterbridge raised to 3.10.14** — You may need to run `npm install -g matterbridge@3.10.14` (#185).
- **Docs and wiki** — Documentation and wiki updates.

### Fixed

- **Scheduled Apple Home clean not starting** — `selectAreas`/`skipArea` awaited a second state update inside the Matter command and hung; the stuck transaction then blocked every later `selectAreas` (#184). If you are on an older rc, restarting Matterbridge clears the stuck state.
- **Command handler errors now logged** — Errors in fire-and-forget command handlers are now logged instead of being lost.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc06] - 2026-10-12

### Added

- **Filter life in Apple Home (V1 devices)** — The Matter HepaFilterMonitoring cluster now shows filter-life % with warning (15% or less) and critical (5% or less) alerts, opt-in via `advancedFeature.settings.enableFilterMonitoring` (default OFF) (#173).
- **Reset filter command** — Resets both the Matter attribute and the device's own consumable timer.
- **Filter life calculation** — Computed from `filter_work_time` against a rated life of 150 hours (540000 s): `round((540000 - filter_work_time) / 540000 * 100)`.
- **Scope and caveats** — V1 protocol devices only (classic S-series and similar); Q10-style devices are excluded for now because the raw data semantics are unverified, and Q7 has no filter-life data source. Please report if the percentage does not match the Roborock app.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc05] - 2026-10-12

### Added

- **Persist cleaning state (experimental)** — New feature flag `advancedFeature.settings.enablePersistCleaningState` (default OFF, V1 models only in this version) saves selected rooms, per-room progress, current room and active map to persistent storage while cleaning, and restores them after a plugin or Matterbridge restart if the robot is still cleaning; saved state older than 3 hours, a changed room list or a finished run starts fresh, and turning the flag off deletes saved data (#181).
- **Persistence caveats** — Nothing is saved at shutdown, so the last status update can be lost; this needs real-robot feedback, please report your results.

### Changed

- **Windows-safe CI scripts** — The `*:ci` scripts are now Windows-safe (#170).
- **Expanded unit tests** — A large set of new unit tests raises coverage without CLI to lines 99.8% and branches 98.4%; tooling only (#161, #178, #182).

### Fixed

- **B01 local UDP client leak** — The client is now stored and closed on re-init and shutdown (#179, #180).

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc04] - 2026-10-11

### Fixed

- **Stale room list on Start** — Tapping Start cleaning in Apple Home no longer shows the previous run's finished rooms; progress is reset immediately on Start and seeded with Pending rows for the selected rooms (or all rooms of the active map).
- **Resume keeps progress** — Resuming from Paused keeps the live progress instead of resetting it.
- **Reliable run-end cleanup** — At run end currentArea and estimatedEndTime are cleared and session timers reset reliably.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc03] - 2026-10-11

### Added

- **Native ServiceArea progress API** — Uses the native Matterbridge 3.10.12 ServiceArea progress/skipArea API; minimum Matterbridge version is now 3.10.12.

### Changed

- **Vite path resolution** — Switched to native Vite `resolve.tsconfigPaths`.
- **Tooling and tests** — Cleaned up tooling and test setup.

### Fixed

- **ServiceArea progress finalization** — On run end, Operating areas become Completed and never-visited areas become Skipped.
- **Progress wiped after finished clean** — Charging is no longer treated as cleaning, so progress is kept after a completed clean.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc02] - 2026-09-23

### Fixed

- **`skipArea` rejected for rooms not currently being cleaned** — Room skip requests are now validated against the active cleaning session so `skipArea` is rejected when targeting a room that isn't currently being cleaned, preventing invalid skip commands from being sent to the device.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.2.0-rc01] - 2026-09-20

### Added

- **B01/Q10 cleaning-progress support for estimated finish time** — B01/Q10 devices now also read cleaning progress (DP 87) into `clean_percent`, so the optional "estimated finish time" feature (off by default, `enableEstimatedEndTime` config flag) now works for B01/Q10 too, not just V1 devices.

### Changed

- **B01/Q10 status codes separated from the canonical status enum** — Q10-specific operation status codes now live in a dedicated `B01Q10OperationStatusCode` enum with a Q10 resolver used only for room/cleaning-progress tracking, and codes 101 (Relocating) and 103 (Mopping) now count as active cleaning; behavior for non-Q10 devices is unchanged.

### Fixed

- **B01/Q10 `currentArea` stuck at null while cleaning** — The Matter `ServiceArea.currentArea` attribute now resolves to the real room for B01/Q10-family vacuums (e.g. Q10 S5+) by reading the device's `room_id_list` telemetry, matching the behavior V1 devices already had.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.9] - 2026-09-20

This release also includes all changes from 1.1.8-rc01..rc07, which were not in public 1.1.8.

### Added

- **Room-boundary containment for V1 room resolution** — Bounding-box containment is checked before nearest-center fallback, fixing wrong-room reports at doorways.
- **Island/noise classification** — Map islands are classified automatically by reason (zone-overlap, wall-adjacent, size-heuristic).

### Changed

- **Matterbridge requirement bumped to 3.10.9** — Updated the required/tested matterbridge version (from 3.9.4 via 3.10.0).
- **Manual island-override CLI flags removed** — `--exclude-islands`, `--no-auto-exclude` and `--highlight-island` are gone; classification is always automatic.

### Fixed

- **Operational error state stuck after error cleared** — Error handling now uses a shared `buildOperationalError` helper and populates error details/label correctly.
- **Room-detection flip-flop on S8 / V1 map devices** — A 2-consecutive-match gate now smooths resolved-room changes.
- **Room indicator flicker and wrong clean mode** — Last-known cleaning area is preserved, `areaId` 0 is valid, and mode resolution is category-aware.
- **Unsupported "Vacuum Then Mop" mode exposed** — The mode is now gated on device capability.
- **Vacuum stuck on one room and false-positive dock error** — V1 `currentArea` no longer freezes, and `isUpdownWaterReady` is excluded from dock error detection.
- **Error-clear transitions not reported** — V1 listeners now run error handling whenever the error field is defined.
- **Size-heuristic classification gate bug** — Noise islands are now filtered as intended.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc07] - 2026-09-13

### Changed

- **Matterbridge dependency bumped to 3.10.9** — Updated the required/tested matterbridge version.

### Fixed

- **Operational error state could get stuck after a vacuum error cleared** — `RvcOperationalState.operationalError` (errorStateId) could remain stuck at a non-zero error value forever once a vacuum error occurred, even after the condition cleared, when dock-station-status reporting was off. Error handling now goes through a shared `buildOperationalError` helper so the state is reliably reset.
- **Error details/label never showed the real error** — `errorStateDetails`/`errorStateLabel` were never populated on real errors, leaving stale "Fully operational" text displayed next to an active error code.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc06] - 2026-08-04

### Fixed

- **Room-detection flip-flop on Roborock S8 / V1 map devices** — `ServiceArea.currentArea` was oscillating between non-adjacent rooms every 1-2 minutes near hub areas (e.g. a corridor bordering many rooms) due to zero temporal smoothing in `AreaManagementService.setV1ResolvedSegment`; a 2-consecutive-match confirmation gate is now required before publishing a resolved room change. This is a follow-up to the room-boundary containment work shipped in 1.1.8-rc05 (PR #154), which was correct per-snapshot but didn't address rapid oscillation across independent map pushes. Only `src/services/areaManagementService.ts` changed; V2 map devices are unaffected.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc05] - 2026-07-28

### Added

- **Room-boundary containment check for V1 room resolution** — `LegacyMapParser.resolveCurrentRoom` now runs a bounding-box containment check before falling back to nearest-center-distance, fixing wrong-room reports at doorways and room thresholds on V1-protocol devices.
- **Full island/noise classification system** — Detected map islands are now classified by reason (zone-overlap, wall-adjacent, size-heuristic) with a real-device-tuned 30% size threshold, superseding the simpler island-numbering approach and always producing `.cleaned.ppm`/`.indexed.ppm` output automatically.

### Changed

- **Manual island-override CLI flags removed** — Removed `--exclude-islands`, `--no-auto-exclude`, and `--highlight-island` along with their underlying features; island/noise classification is now always-on and automatic.

### Fixed

- **Size-heuristic classification gate bug** — Corrected a bug in the size-heuristic gate used during island classification so noise islands are filtered as intended.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc04] - 2026-07-22

### Fixed

- **Room indicator flickering/mismatching during multi-room cleans** — Service-area handling now preserves the last-known cleaning area and correctly treats an `areaId` of `0` as valid instead of falsy, so HomeKit no longer flickers to the wrong room or drops the room indicator while the vacuum works through a multi-room clean.
- **Clean mode incorrectly falling back to "Automatic"** — Mode resolution is now category-aware when matching water-flow/route combinations, so running a specific mode like Max with a non-canonical combo is reported correctly instead of falling back to a generic "Automatic" in HomeKit.
- **Unsupported "Vacuum Then Mop" mode shown in HomeKit** — The OneTime clean mode is now gated on device capability, so devices that don't support "Vacuum Then Mop" no longer expose it as a selectable mode.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc03] - 2026-07-22

### Changed

- **Requires matterbridge@3.10.0** — Minimum required Matterbridge version bumped from `3.9.4` to `3.10.0`. This is a dependency-version-only update; no plugin code changes were required, and all verification gates passed against the real matterbridge 3.10.0 API.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc02] - 2026-07-22

### Fixed

- **Vacuum stuck showing "Cleaning" a single room during scheduled/multi-room cleans** — On V1-protocol Roborock devices, `handleCleaningWithoutInfo` could freeze `currentArea` on the first room, so Apple Home kept reporting the vacuum as permanently cleaning that room even after it moved on to clean other rooms in the schedule.
- **False-positive dock error shown while idle/charging** — The `isUpdownWaterReady` dss-bitfield was mistakenly included in dock error detection, causing an "Unable to Complete Operation" error to appear in Apple Home even when the vacuum had no real fault and was simply idle or charging on the dock.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8-rc01] - 2026-07-20

### Fixed

- **Error-clear transitions not reported to Matter controller** — `V1StatusListener` and `handleHomeDataMessage` only ran the error-handling path when the error code was non-zero, so a device clearing an error never reached the existing clear-to-`NoError` reset logic. Both gates now fire whenever the error field is defined, matching the already-correct `B01StatusListener` pattern.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.8] - 2026-09-20

### Fixed

- **Roborock Q10 actively-cleaning status code 104 not recognized** — Added the non-canonical raw status code `104` (reported by Q10 S5+ while cleaning) to the known operation status codes and cleaning states, so ServiceArea progress and current-area updates are no longer silently dropped during an active clean.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7] - 2026-07-17

### Changed

- **Requires matterbridge@3.9.4** — Minimum required Matterbridge version bumped from `3.7.1` to `3.9.4` across the `1.1.7` pre-release cycle.

### Added

- **Roborock Q5 Pro support** — Added Q5 Pro to the list of supported devices.
- **Multi-map switching** — Switching between multiple maps is now supported, with detection of active-map changes and correct default-map selection at startup and after cleaning.
- **Service-area cleaning ETA and completion signaling** — Wired `OperationCompletion`, `SkipArea`, and per-room estimated end time from live clean progress into the Matter service-area cluster.
- **Clean-all-rooms via SELECT_AREAS** — Selecting all rooms through the RVC service-area cluster now triggers a whole-home clean instead of being ignored, including via HomeKit automations that request an empty/global room selection.
- **DirectModeChange support for RVC Clean Mode** — Clean mode (e.g. Vacuum/Mop/Clean) can now be changed by Apple Home while a clean is actively running, without requiring the device to return to idle first.
- **`b01-map-info` CLI command** — New diagnostic command for testing the B01 map parser against a live device, for both Q7 and Q10 B01 devices.

### Fixed

- **Scheduled/automation full-home clean only cleaning the last-selected room** — An empty room selection (signaling "clean all") was silently ignored instead of clearing the previous selection, and `ServiceArea.selectedAreas` wasn't being correctly published for that case either. Both the request-handling and Matter-attribute paths now correctly propagate a global clean.
- **`ChangeToMode(Idle)` had no effect on the real device** — Added an `IdleModeHandler` mapping the Matter `RvcRunMode` Idle mode to the device's `pauseClean` command.
- **Real-time status updates stalling per-device** — Replaced a global "all devices have a real-time connection" short-circuit with a per-device staleness check, so a stale device still receives status updates even while other devices are on a live connection. Also fixed falsy-value checks that dropped legitimate `0` values for battery level, suction power, and water box mode.
- **Rooms not showing after plugin startup** — Fixed a two-part issue where service-area rooms failed to appear after the plugin started, including a startup crash where the Matter ServiceArea cluster rejected areas with a `mapId` before the first multimap query had populated `supportedMaps`.
- **Multi-map cleaning progress stuck on "Preparing"/"Traveling"** — Guarded active-map updates so progress state advances correctly during multi-map cleaning runs.
- **Device status listeners not gated by protocol** — Status listeners are now correctly gated by device connection protocol, preventing cross-protocol event leakage.
- **B01 room icons and names** — `roomTypeId` values from B01 devices now map to the correct Apple Home room category icons; Q7 map upload switched to `upload_by_maptype` with normalized B01 room names.
- **Roborock Q10 S5+ (B01 protocol) map parsing** — Q10 map pushes were incorrectly routed through the Q7-only AES+zlib SCMap-protobuf path and failed with "incorrect header check" on every push. Added a marker-byte classifier that routes Q10-shaped payloads to a dedicated LZ4 block decompressor and Q10-specific field parser; the Q7 pipeline is unaffected. Also fixed handling of Q10's live position/trace packets sent on the same channel during cleaning, which were previously falling through to the Q7 path and crashing.
- **Roborock Q10 MaxPlus suction power wire value** — Q10 devices set to MaxPlus suction power were sending Q7's wire value instead of Q10's; MaxPlus now correctly maps to the Q10-specific wire value.
- **Previously-cleaned rooms staying marked "Cleaned" at the start of a new clean** — `ServiceArea.progress` is now reset whenever a genuinely new clean starts, whether triggered via Matter/Apple Home (the `Idle` transition or a `RvcServiceArea.selectAreas` call) or externally (Roborock app, robot schedule, physical button), so newly cleaned rooms no longer inherit stale completion state from a prior session.
- **Vacuum/dock error-code to Matter `ErrorState` mappings** — corrected several mis-mapped `VacuumErrorCode`/`DockErrorCode` entries (dust bin, water tank, and mop-related error states) that were resolving to the wrong `RvcOperationalState.ErrorState`, and added the missing `AutoEmptyDockFanError` code.

### Refactored

- **Dead code and unused dependency removal** — Deleted 22 unused error subclasses and their tests, an empty settings file, an orphaned dependency, and an unused runtime path.
- **Consolidated device state and service-area handling** — Extracted a shared state-update helper and merged duplicate branches in service-area handling, with expanded test coverage.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc15] - 2026-07-14

### Fixed

- **Stale service-area "Cleaned" progress no longer bleeds into a new clean** — Room progress from a previous clean is now reset whenever a genuinely new clean starts, whether triggered externally (Roborock app, robot schedule, physical button) or via Matter/Apple Home's "start cleaning" command, so newly cleaned rooms no longer inherit stale completion state.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc14] - 2026-07-14

### Fixed

- **Previously-cleaned rooms staying marked "Cleaned" at the start of a new clean** — `ServiceArea.progress` is now reset to `[]` both when the vacuum transitions to `Idle` and when `RvcServiceArea.selectAreas` is called, so Apple Home no longer shows rooms from a prior cleaning session as already cleaned when a brand-new clean starts.
- **Vacuum/dock error-code to Matter `ErrorState` mappings** — corrected several mis-mapped `VacuumErrorCode`/`DockErrorCode` entries (dust bin, water tank, and mop-related error states) that were resolving to the wrong `RvcOperationalState.ErrorState`, and added the missing `AutoEmptyDockFanError` code.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc13] - 2026-07-13

### Fixed

- **Roborock Q10 MaxPlus suction power wire value** — Q10 devices set to MaxPlus suction power were sending the wrong wire value (Q7's value instead of Q10's) because `B01VacuumModeResolver.resolveVacuumMode` always sent wire value `5`; MaxPlus now correctly maps to the Q10-specific wire value `8`, matching the split `resolveQ7VacuumMode`/`resolveQ10VacuumMode` pattern already used for clean mode resolution.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc12] - 2026-07-12

### Added

- **`b01-map-info` CLI command** — new diagnostic command for testing the B01 map parser against a live device, works for both Q7 and Q10 B01 devices (renamed from `b01-map-parser-test` for clarity).

### Fixed

- **Roborock Q10 S5+ (B01 protocol) map parsing** — Q10 map pushes (protocol 301) were incorrectly routed through the Q7-only AES+zlib SCMap-protobuf path and failed with "incorrect header check" on every push. Added a marker-byte classifier in `B01MapParser` that routes Q10-shaped payloads to a new hand-rolled LZ4 block decompressor and Q10-specific field parser, so room list and map ID now parse correctly; the Q7 pipeline is unaffected.
- **Q10 live position/trace packets during cleaning** — the Q10 also sends a second, smaller payload type (marker `0x02 0x01`, live position/trace packets) on the same protocol 301 channel, distinct from the full map packet (marker `0x01 0x01`). This was falling through to the Q7 path and crashing on every clean; added trace-packet classification and parsing (`b01Q10TraceParser.ts`).
- **ServiceArea startup crash on map update before multimap query** — the Matter ServiceArea cluster's `#assertSupportedAreas` reactor rejected Areas written with a non-null `mapId` while `supportedMaps` was still empty, which happened on every map update right after plugin startup/reconnect, before the first multimap query populated `supportedMaps`. Fixed by backfilling `supportedMaps` from the computed areas' distinct `mapId`s in `getSupportedAreas.ts`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc11] - 2026-07-12

### Fixed

- **selectedAreas still resetting to `[]` after a global clean** — Corrects the rc09 fix, which did not fully work: `MatterbridgeServiceAreaServer.selectAreas()` was forwarding the original empty request to the base `matter.js` class after our command handler ran, silently overwriting our `updateAttribute`-based fix within the same command invocation. `RoborockServiceAreaServer` now overrides `selectAreas()` to forward the resolved room list into `super.selectAreas(...)` instead, so the base class's own write is correct.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc10] - 2026-07-11

### Changed

- **Minimum matterbridge version bumped to 3.9.4** — Updated the required peer `matterbridge` version from 3.9.0 to 3.9.4 in `package.json` (`precondition`, `engines.matterbridge`), `README.md`, and `docs/onboarding.md`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc09] - 2026-07-11

### Fixed

- **ChangeToMode(Idle) had no effect on the real device** — Added an `IdleModeHandler` mapping the Matter `RvcRunMode` Idle mode to the device's `pauseClean` command.
- **selectedAreas not reflecting global cleans** — Apple Home showed no rooms selected when triggering a "clean everything" automation (empty room list); the `ServiceArea.selectedAreas` Matter attribute is now correctly published for that case.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc08] - 2026-07-10

### Added

- **Clean-all-rooms via SELECT_AREAS** — Selecting all rooms through the RVC service-area cluster now triggers a whole-home clean instead of being ignored.
- **Per-area estimated end time** — Each service area now reports its own estimated cleaning completion time, sourced from live clean progress.
- **DirectModeChange support for RVC Clean Mode** — Clean mode (e.g. Vacuum/Mop/Clean) can now be changed by Apple Home while a clean is actively running, without requiring the device to return to idle first.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc07] - 2026-07-07

### Fixed

- **Multi-map cleaning progress stuck on Preparing/Traveling** — Guarded active-map updates so progress state advances correctly during multi-map cleaning runs.
- **Wrong default map selected at startup and after cleaning** — Multi-map areas are now sorted by `mapId`, ensuring the correct default map is chosen at plugin startup and after a clean completes.

### Refactored

- **Removed dead code and unused dependency** — Deleted 22 unused error subclasses and their tests, an empty `ExperimentalFeatureSetting.ts` file, the orphaned `node-persist-manager` dependency, and the unused `handleCloudMessage.ts` runtime.
- **Consolidated device state and service-area handling** — Extracted a shared `applyResolvedStateUpdates` helper in `deviceStateHandler` and merged duplicate branches in `serviceAreaHandler`, with added test coverage for `handleDeviceStatusSimpleUpdate`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc06] - 2026-07-07

### Added

- **Roborock Q5 Pro support** — Added Q5 Pro to the list of supported devices.
- **Service-area cleaning ETA and completion signaling** — Wired `OperationCompletion`, `SkipArea`, and per-room estimated end time from live clean progress into the Matter service-area cluster.

### Changed

- **B01 room icons mapped to Apple Home categories** — `roomTypeId` values from B01 devices now map to the appropriate Apple Home room category icons.
- **B01 Q7 map upload normalized** — Q7 maps now use `upload_by_maptype`, with B01 room names normalized to match.

### Fixed

- **Rooms not showing after plugin startup** — Fixed a two-part issue where service-area rooms failed to appear after the plugin started.
- **Device status listeners gated by protocol** — Status listeners are now correctly gated by device connection protocol, preventing cross-protocol event leakage.

### Refactored

- **Unit tests updated** — Test coverage adjusted to match the room-visibility fixes and service-area ETA wiring.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc05] - 2026-06-26

### Added

- **Map info caching for area resolution** — `AreaManagementService` now caches `MapInfo` per device, avoiding a fresh fetch to resolve the map ID for `getRoomMap`.
- **`allowV1AreaUpdate` flag** — Lets `MapInfoListener` skip V1 map parsing when live map updates are disabled and V2 responses are already available.

### Fixed

- **Supported areas not populated from map info** — Supported areas are now populated from `MapInfo.allRooms` when `hasRooms` is true; `rawArrayToMapRoomDto` now uses the resolved map ID instead of always defaulting to `0`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc04] - 2026-06-25

### Added

- **Multi-map switching** — Added support for switching between multiple maps, with detection of active-map changes.

### Fixed

- **Map routing simplified** — Simplified map routing logic and aligned the V1/V2 dispatcher split with updated test coverage.
- **`getRoomMap` return value restored** — Fixed a regression where `getRoomMap` stopped returning data; added the `liveMapUpdates` config option.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc03] - 2026-06-24

### Added

- **`requiresBody` broadcaster guard** — Broadcasters now skip bodyless messages instead of processing them as empty payloads.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc02] - 2026-06-23

### Fixed

- **Real-time status updates stalling per-device** — Replaced the global "all devices have a real-time connection" short-circuit in `requestHomeData` with a per-device staleness check (`lastUpdateAt + WATCHDOG_THRESHOLD_MS`), so a stale device now still receives status updates even while other devices are on a live connection.
- **Zero-value fields dropped in home data updates** — `handleHomeDataMessage` used falsy checks for `batteryLevel`, `suctionPower`, and `waterBoxMode`, incorrectly treating a legitimate `0` value as missing; now uses explicit `!= null` checks.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.6] - 2026-05-16

### Added

- **Base Q Revo device support** — Added `roborock.vacuum.a75` to `DeviceModel` enum.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.7-rc01] - 2026-04-03

### Changed

- **Requires matterbridge@3.7.1** — Minimum required Matterbridge version bumped to `3.7.1`.

### Fixed

- **Scheduled full-home clean runs only previously selected room** — After cleaning a single room, a subsequent automation or scheduled full-home clean would incorrectly clean only that room. Root cause: `selectAreas` with an empty list (signaling "clean all") was silently ignored instead of clearing the selection. The empty list is now forwarded correctly so the next start command executes global cleaning.

### Refactored

- **`Q10RequestCode` enum values renamed** — `rpc_request`/`rpc_response` renamed to `common_request`/`dps_request` for clarity.
- **`B01PendingResponseTracker` simplified** — Removed protocol-matching; resolves with flattened data array instead.
- **`getNetworkInfo` implemented** for Q10 dispatcher.
- **`executeCommandHandler` signature updated** in tests to match current API.

### Updated Dependencies

- `axios`, `mqtt`, `nodemailer`, ESLint toolchain, and `vitest` updated to latest versions.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5] - 2026-03-15

### Changed

- **Requires matterbridge@3.6.1** — Official release of `1.1.5`. Minimum required Matterbridge version is `3.6.1`.

### Added

- **Burst polling after vacuum commands** — Polls device every 10 seconds until idle/docked after triggering start, resume, or go home.
- **Per-device model name override** — Auto-populates `deviceProductNames` in config on first run when "Override Matter Configuration" is enabled.
- **Full MQTT lifecycle email notifications** — Covers connected, offline, close, and error events.
- **Device OTA status handling** — Handles protocol 500 (`device_status_ota`) messages for firmware update status and progress.
- **Email notification test on startup** — Sends a test email on `onConfigure` to verify SMTP settings.

### Fixed

- **"Traveling to room" status accuracy** — Stays visible until cleaning actually starts, using `clean_area` and `clean_time` to detect travel vs. cleaning.
- **State resolver expanded** — All active cleaning statuses (`ManualMode`, `RoomClean`, `ZoneClean`, `SpotCleaning`, mop variants) now fully respect modifier flags.
- **Sleeping and InError statuses** — Both are now Priority 0 overrides returning correct states based on `inCleaning` and `isExploring` flags.
- **`Paused` status preserves area context** — `cleaning_info` is now considered relevant when the vacuum is paused.
- **Single-room `currentArea` preserved** — When `cleaning_info` is absent and only one room is selected, `currentArea` is set to that room's area ID.
- **Email notifications suppressed during keep-alive reconnects** — `isForceReconnecting` flag prevents false alerts on intentional reconnections.
- **Charging state regression** — `handleDeviceStatusUpdate` no longer overrides `Charging` with `Docked` while still charging.
- **MQTT subscription race condition** — `subscribeToQueue()` called before `connectionBroadcaster.onConnected()` to avoid missed responses.
- **Local client stale socket race condition** — Closure-captured socket reference prevents old `close` events from destroying newly created sockets.
- **MQTT fallback during local reconnect** — `ClientRouter` falls back to MQTT and logs a notice while local client is reconnecting.
- **`correct type of selectedAreas`** — Typed as `number[]` instead of `ServiceArea.Area[]`, fixing incorrect `.areaId` access.
- **Properly await all async calls** — All message handler functions now correctly `await` async operations to prevent unhandled rejections.
- **Per-device polling interval** — Each device now maintains its own independent polling interval keyed by DUID, fixing multi-vacuum sync.
- **`vendorId` type safety** — Uses `VendorId` type for correct type assignment.
- **`B01VacuumModeResolver` class to const** — Resolves `@typescript-eslint/no-extraneous-class` ESLint error.
- **Test async assertions awaited** — Fixes `vitest/valid-expect` ESLint errors.
- **Array type notation unified** — `Array<T>` replaced with `T[]`.
- **`pending.has(messageId)` key fix** — Map key is `duid:messageId` string, not raw numeric `messageId`.

### Improved

- **Connection lifecycle clarity** — `AbstractConnectionListener` exposes `onOffline` and `onClose` as distinct callbacks.
- **Reduced response noise** — `V1ResponseBroadcaster` silently drops simple ok responses.
- **Message result type safety** — `MessageResult` uses strongly-typed enums instead of raw numeric values.
- **`deviceNotify` callback removed** from `PollingService` — Unused after async refactor.
- **Whitelist accepts DUIDs only** — Simplified to raw DUID string matching.
- **State change logging** — Includes both human-readable label and numeric code for easier tracing.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc09] - 2026-03-14

### Changed

- **Requires matterbridge@3.6.1** — Minimum required Matterbridge version bumped to `3.6.1`. Run `npm install -g matterbridge@3.6.1` before updating.
- **`vendorId` now uses `VendorId` type** — Assignment updated to use the correct `VendorId` type for stricter type safety.

### Improved

- **`PollingService` now tracks one interval per device** — Previously, if an account had two vacuums, activating local polling for the second vacuum would cancel the first vacuum's polling interval, leaving only one vacuum syncing status at a time. Each device now maintains its own independent polling interval keyed by DUID, so all vacuums on the same account sync concurrently.

### Fixed

- **ESLint: `B01VacuumModeResolver` converted from class to const object** — Resolves `@typescript-eslint/no-extraneous-class` error; all callers remain unchanged.
- **ESLint: async assertions properly awaited in tests** — `vitest/valid-expect` errors resolved by inlining awaited assertions instead of capturing them in variables.
- **ESLint: array type notation unified** — `Array<T>` replaced with `T[]` to satisfy `@typescript-eslint/array-type`.
- **Test: `pending.has(messageId)` fixed to use correct string key** — Map key is `duid:messageId` (string), not the raw numeric `messageId`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc08] - 2026-03-07

### Fixed

- **"Traveling to room" now stays visible until cleaning actually starts** — Previously, Apple Home would flash "Traveling to room" for only a brief moment before switching to "Vacuuming", even while the robot was still on its way. The plugin now correctly holds the "Traveling to room" status until the robot has reached the room and begun cleaning. The plugin uses `clean_area` and `clean_time` from the robot's status to detect whether cleaning has actually started: as long as both remain at zero, the robot is still traveling and Apple Home will reflect that accurately.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc07] - 2026-03-02

### Fixed

- **Correct type of `selectedAreas`** — `selectedAreas` attribute is now typed as `number[]` instead of `ServiceArea.Area[]`, matching the actual attribute value stored in Matter. This fixes incorrect property access (`.areaId`) when setting `currentArea` for single-room cleaning scenarios.
- **Properly await all async calls** — All message handler functions in `PlatformRunner`, `B01ResponseBroadcaster`, `V1ResponseBroadcaster`, and related routing layers now correctly `await` async operations (`executeWithRobot`, `updateRobotWithPayload`, `triggerDssError`, `updateFromHomeData`, broadcaster `onMessage`). Previously these were fire-and-forget, which could cause unhandled promise rejections and race conditions.

### Improved

- **`deviceNotify` callback removed from `PollingService`** — The callback was unused after the async refactor and has been removed to simplify the service interface.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc06] - 2026-03-01

### Fixed

- **State resolver expanded to all active cleaning statuses** — `ManualMode`, `RoomClean`, `ZoneClean`, `SpotCleaning`, and all mop variants now fully respect modifier flags (`isLocating`, `isExploring`, `inWarmup`, `inReturning`). Previously only the base `Cleaning (5)` status applied these modifiers, causing incorrect run mode and operational state for all other cleaning variants.
- **Sleeping status correctly resolved** — `Sleeping (2)` is now a Priority 0 override: returns `Cleaning+Paused` when `inCleaning` is set, `Mapping+Paused` when `isExploring` is set, and `Idle+Paused` for the base case. Previously it fell through to the generic modifier chain and could produce incorrect states.
- **InError status correctly resolved** — `InError (12)` is now a Priority 0 override: returns `Cleaning+Error` when `inCleaning` is set, `Mapping+Error` when `isExploring` is set, and `Idle+Error` for the base case.
- **`Paused` status included in area-context check** — `cleaning_info` is now considered relevant when the vacuum is paused, preserving area and map context across pause events.

---

## [1.1.5-rc05] - 2026-02-28

### Fixed

- **Single-room `currentArea` preserved when `cleaning_info` is absent** — When a vacuum is cleaning with exactly one room selected and no `cleaning_info` is reported, `currentArea` is now set to that room's area ID instead of being cleared to null. Previously this caused Apple Home to lose track of which room was being cleaned in single-room scenarios.
- **Email notifications suppressed during periodic keep-alive reconnects** — `MQTTClient` now tracks forced reconnections initiated by `keepConnectionAlive` via an `isForceReconnecting` flag. `onClose` and `onConnected` broadcaster events are skipped when the reconnection is intentional, so email alerts are only sent on genuine connection loss or errors.

### Breaking Changed

- **Whitelist now accepts DUIDs only** — Device filtering via the White List configuration now matches on DUID exclusively. The previous `<Name>-<duid>` format and name-based matching are no longer supported; enter the raw DUID string directly.
- **Requires matterbridge@3.5.6** — This release upgrades the minimum required Matterbridge version to `3.5.6`. Please run `npm install -g matterbridge@3.5.6` before updating the plugin.

### Improved

- **Server Mode documented in README** — Added clear guidance explaining that Server Mode allows a single Matterbridge instance to host multiple vacuums, as an alternative to running separate instances.
- **Whitelist schema description updated** — The plugin configuration UI now shows an accurate description of the White List field, reflecting the duid-only format and its interaction with Server Mode.
- **State change logging shows both name and numeric code** — Run mode and operational state notifications now include the human-readable label alongside the numeric code for both current and resolved states, making it easier to trace state transitions in logs.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc04] - 2026-02-28

### Fixed

- **MQTT subscription race condition on connect** — `subscribeToQueue()` is now called before awaiting `connectionBroadcaster.onConnected()`. Previously, if an email notification was enabled, the SMTP send inside `onConnected` could delay the subscription long enough for a `get_network_info` response to arrive before the response topic was subscribed — causing a timeout and MQTT-only fallback on every startup.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc03] - 2026-02-28

### Added

- **Full MQTT lifecycle email notifications** — Email notifications now cover all MQTT connection events: connected, offline, close, and error — giving complete visibility into connectivity changes.
- **Extended dock type support** — New `DockType` enum values added for broader dock hardware compatibility.

### Fixed

- **State resolution priority for Cleaning** — Fixed incorrect state priority order: `isLocating`/`isExploring` now takes precedence over `inWarmup`, which takes precedence over `inReturning`, matching actual device behaviour.
- **Missing mopping statuses in area check** — The guard that resets `currentArea` and `selectedAreas` when no `cleaningInfo` is present now covers all mopping and combined clean+mop operation codes (`RoomMopping`, `ZoneMopping`, `CleanMopCleaning`, `CleanMopMopping`, and their room/zone variants). Previously these states bypassed the check, leaving stale area data in Matter.

### Improved

- **Connection lifecycle clarity** — `AbstractConnectionListener` now exposes `onOffline` and `onClose` as distinct callbacks instead of a single `onDisconnected`, allowing listeners to distinguish a network loss from an explicit connection close.
- **Reduced response noise** — `V1ResponseBroadcaster` now silently drops simple ok responses, cutting down on redundant log output.
- **Message result type safety** — `MessageResult` now uses strongly-typed enums (`OperationStatusCode`, `DockType`, etc.) instead of raw numeric values, reducing the risk of mis-mapped states.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc02] - 2026-02-27

### Added

- **Email notification test on startup** — When email notifications are enabled, the plugin now sends a test email on `onConfigure` to verify the SMTP settings are correct. A successful email confirms your configuration is working.
- **Device OTA status handling** — The plugin now handles protocol 500 (`device_status_ota`) messages from the device. Firmware update status, progress, and device online/offline events are logged automatically.

### Fixed

- **Local client stale socket race condition** — Replaced the `intentionalDisconnect` flag (shared mutable state, time-sensitive) with a closure-captured socket reference in `close`, `error`, and `end` event handlers. When a ping-timeout reconnect fires, the old socket's async `close` event is now rejected via identity check (`this.socket !== socket`), preventing it from destroying the newly created socket mid-handshake.
- **MQTT fallback during local reconnect** — While the local client is reconnecting, `ClientRouter` now falls back to MQTT and emits a notice log instead of silently failing or waiting.
- **`ConnectionBroadcaster` now requires a logger** — Constructor updated to accept `AnsiLogger`; `register` and `unregister` now emit notice logs for observability.
- **`ClientRouter` field rename** — `connectionListener` renamed to `connectionBroadcaster` for naming consistency with `AbstractClient`.
- **`DisconnectNotificationListener` stub methods** — `onConnected`, `onError`, and `onReconnect` now log the duid at debug level instead of being empty stubs.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.5-rc01] - 2026-02-23

### Added

- **Per-device model name override** — When "Override Matter Configuration" is enabled, the plugin now auto-populates `deviceProductNames` in the config on first run with each device's serial number and model as the default name. Edit any entry to customise the model name shown in Apple Home per device. Per-device names take priority over the global default product name.
- **Burst polling after vacuum commands** — After triggering a vacuum action (start, resume, go home), the plugin polls the device every 10 seconds until it reaches an idle/docked state. This ensures Matter reflects the latest state promptly after a command, without relying solely on MQTT or periodic refresh. Polling is scoped per device and auto-starts when the device transitions to a Cleaning or Mapping state.

### Fixed

- **Charging state regression** — `handleDeviceStatusUpdate` no longer overrides `Charging` with `Docked` while the device is still on the dock charging. The transition from `Charging → Docked` is now owned exclusively by `handleBatteryUpdate` once the battery reaches full charge.

### Improved

- **Apple Home label clarity** — Schema labels for the Matter Configuration Override section now consistently reference "Apple Home" and "Model Name" to make it clearer what each setting affects.
- **Device name simplification** — Device name no longer appends the DUID suffix, reducing visual noise in device listings.
- **Serial number detection** — V10-protocol devices now fetch the serial number via `get_serial_number` on first startup. Q7/Q10 devices fall back to the DUID as the serial number.
- **Burst polling visibility** — Notice logs are now emitted when burst polling starts and stops per device, making it easier to trace polling activity in logs.
- **Richer state resolution log** — The resolved state notice now includes raw `runMode` and `operationalState` numeric values alongside human-readable names for easier debugging.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4] - 2026-02-22

### Breaking Changes

- **Node.js 24 required** — This release requires Node.js `>=24 <25`. If you are running Node.js 22 or earlier, you must upgrade before installing this version.
- **Matterbridge 3.5.5 required** — This release requires Matterbridge `^3.5.5`. Please update Matterbridge before updating the plugin.

### Added

- **Configurable Matter device identity** — New "Override Matter Configuration" option under Advanced Features. When enabled, you can set a custom vendor name, vendor ID, product name, and product ID used during Matter device discovery, replacing the plugin defaults.
- **Vacuum error status control** — New "Include Vacuum Error Status" option under Advanced Features. When disabled (default), vacuum error events are ignored, preventing unnecessary error state changes in Matter. Enable it to have vacuum and dock errors reported through Matter operational state.
- **Automatic restart after clearing storage** — After clearing persistence storage, the plugin now prompts an automatic restart via WebSocket instead of requiring manual intervention.

### Fixed

- **Offline devices not registered** — Devices that fail to connect to the local network are now registered in Matterbridge in MQTT-only mode instead of being silently skipped. Previously, multiple vacuums where only one was on the local network could result in the other never appearing.
- **Routine cleaning triggered wrong scene** — `buildCleanCommand` now correctly subtracts the area ID offset before passing it to `startScene`, fixing routines doing nothing or triggering the wrong scene.
- **Plugin startup crash on old configs** — Fixed `TypeError: Cannot read properties of undefined (reading 'overrideMatterConfiguration')` when an existing config had an `advancedFeature` object without a nested `settings` block.
- **Communication crash on primitive result** — Fixed `Cannot use 'in' operator to search for 'state' in 104` crash when a device returns a primitive value instead of a status object.
- **MQTT commands failing silently** — Fixed commands that could fail with no error due to a missing protocol version on outgoing requests.
- **Race condition on disconnect** — Fixed an issue where device disconnection could cause unexpected reconnection loops.

### Improved

- **Multi-device MQTT-only support** — Devices unable to join the local network now fully participate via MQTT, with correct per-device message routing using DUID filtering.
- **Multiple map active map detection** — The plugin now correctly identifies which map is active when multiple maps are saved. Rooms are matched to the correct map using room ID and name mappings.
- **Device name uniqueness** — Device name now appends the DUID suffix (`{name}-{duid}`) to prevent name collisions when multiple vacuums share the same display name.
- **Broader device compatibility** — Devices that do not report a serial number are now fully supported. The plugin uses `duid` as the device identifier across all models.
- **Dock station error reporting** — Dock errors (water tank empty, dust bin full, brush jammed, etc.) are now reported through Matter operational state.
- **"Vacuum then Mop" mode visibility** — The combined mode is now only shown on devices that support it, giving a more accurate mode list per device.
- **Better 2FA experience** — Two-factor authentication now shows a clear toast notification with verification code instructions.
- **Improved connection readiness** — The plugin now validates that both `isReady()` and `isConnected()` are true before sending commands, reducing failed requests after reconnects.
- **Reduced API polling** — Devices with an active real-time connection no longer trigger unnecessary periodic data requests.
- **Clean mode architecture** — Clean mode capability registration is now centralized into `DeviceCapabilityRegistry` for better maintainability across all device models.

### Internal

- Added troubleshooting guide for the stuck-at-updating issue (`troubleshoot/STUCK_AT_UPDATING_ISSUE.md`).
- Extracted Hawk authentication into private methods matching the Python reference implementation.
- Refactored start cleaning flow and routine cleaning into `roborockService` for clearer responsibility.
- Expanded unit test coverage across platform, communication, routing, and service modules.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc14] - 2026-02-21

### Fixed

- **Offline device not registered** — Devices that fail local network connection (e.g. `online: false`) are now registered in Matterbridge in MQTT-only mode instead of being silently skipped. Previously, a failed `get_network_info` request caused an early return, resulting in only one device appearing when multiple vacuums were configured.
- **Message routing DUID filtering** — `V1ResponseBroadcaster` and `B01ResponseBroadcaster` now filter incoming messages by `duid` before dispatching to listeners, preventing messages intended for one device from being routed to another device's listeners.
- **Multiple map active map update** — `getRoomMap` is now only called when `isMultipleMapEnabled` is enabled, avoiding unnecessary MQTT requests for single-map setups.
- **`SimpleMessageListener` crash on non-object result** — Fixed `Cannot use 'in' operator to search for 'state' in 104` error when a device returns a primitive value (e.g. `result: [104]`) instead of a status object. Added `typeof` guard before the `'state' in messageBody` check.

### Improved

- **MQTT connection readiness check** — `initializeMessageClient` now waits for both `isReady()` and `isConnected()` before proceeding, ensuring the MQTT connection is fully established.
- **MQTT topic logging** — The full MQTT publish topic is now included in the debug log for easier tracing.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc13] - 2026-02-21

### Refactored

- **Clean mode registration** — Centralized clean mode capability registration into `DeviceCapabilityRegistry`, replacing scattered registration logic across multiple handlers. Improved type safety and readability across `cleanModeConfig`, `cleanModeUtils`, `modeResolver`, and related handlers.

### Internal

- Minor code cleanup in `behaviorConfig.ts` and `runtimeHelper.ts`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc12] - 2026-02-21

### Fixed

- **Device name uniqueness** — Device name now includes the `duid` suffix (`{name}-{duid}`) with whitespace stripped, preventing name collisions when multiple vacuums share the same display name.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc11] - 2026-02-21

### Fixed

- **Routine scene ID off-by-offset** — `buildCleanCommand` now subtracts `SCENE_AREA_ID_MIN` from the Matter `areaId` before passing it to `startScene`, recovering the correct Roborock scene ID. Previously the Matter offset was included, causing the wrong scene to be triggered and the vacuum doing nothing.
- **`startScene` response parsing** — `startScene` now checks `apiResponse.success` instead of `apiResponse.result`. The Roborock execute-scene endpoint returns `{"success": true}` with no `result` field; the old check always evaluated to falsy and logged a false failure even when the API call succeeded.

### Internal

- Extracted Hawk authentication logic into private `getHawkAuthentication` and `processExtraHawkValues` methods on `RoborockIoTApi`, matching the Python reference implementation. Nonce now uses URL-safe base64url encoding and the header format matches the Python library exactly.
- Added `success` and `status` fields to `ApiResponse<T>`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc10] - 2026-02-21

### Fixed

- **Device identifier consistency** — `RoborockVacuumCleaner` now always uses `duid` as the device identifier instead of falling back to `serialNumber`. This ensures consistent device identity across all models, including those that do not report a serial number.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc09] - 2026-02-20

### Fixed

- **Plugin startup crash on old configs** — Fixed `TypeError: Cannot read properties of undefined (reading 'overrideMatterConfiguration')` that occurred when an existing config had an `advancedFeature` object without a nested `settings` block. Advanced feature settings are now safely accessed via config manager methods with proper `?? false` fallbacks, and `matterOverrideSettings` always returns a non-undefined value.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc08] - 2026-02-20

### Added

- **Configurable Matter vendor/product ID** — New "Override Matter Configuration" option under Advanced features. When enabled, you can set a custom vendor name, vendor ID, product name, and product ID used during Matter device discovery, replacing the plugin defaults.
- **Troubleshooting guide for stuck-at-updating issue** — Added a detailed guide (`troubleshoot/STUCK_AT_UPDATING_ISSUE.md`) to help diagnose and resolve network switch compatibility problems that can cause the plugin to get stuck at the "Updating" phase.

### Fixed

- **Message listener stability** — `SimpleMessageListener` now silently ignores invalid or malformed messages instead of failing, improving overall communication reliability.

### Improvements

- **Multi-map active map detection** — The plugin now correctly identifies which map is currently active when multiple maps are saved on the vacuum. Rooms are matched to the right map using room ID and name mappings, ensuring accurate area reporting.
- **Cleaner start cleaning flow** — Cleaning initialization logic has been consolidated from `messageRoutingService` into `roborockService` for clearer responsibility and easier maintenance.
- **Routine cleaning refactored** — The routine cleaning method has been restructured with a cleaner separation of concerns across `roborockService`, `areaManagementService`, and `messageRoutingService`.

### Internal

- Formatted `roborockService.changeCleanMode` for improved readability.
- Added `roomMapInfoListener` to handle room-to-map data updates from device messages.
- Updated tests for `MapInfo`, `RoomIndexMap`, `getSupportedAreas`, `platformRunner`, area management, and routing services.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc07] - 2026-02-18

### Added

- **Vacuum error status control** — New "Include Vacuum Error Status" option under Advanced features. When disabled (default), vacuum error events are ignored, preventing unnecessary error state changes in Matter. Enable it to have vacuum and dock station errors reported through Matter operational state.

### Internal

- Added `includeVacuumErrorStatus` to schema, config type, config manager, and platform runner.
- Updated all test fixtures to include the new configuration property.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc06] - 2026-02-17

### Improvements

- **Better notification experience** — Two-factor authentication now shows a toast notification with clear verification code instructions, so you never miss when action is needed.
- **Clearer status messages** — Notifications throughout the plugin now display with severity levels (success, warning, info) for easier visual distinction.
- **Automatic restart after clearing storage** — After clearing persistence storage, the plugin now prompts an automatic restart via WebSocket instead of requiring you to do it manually.
- **Expanded device compatibility** — Devices that do not report a serial number are now properly supported. `DeviceRegistry` uses `duid` instead of serial number as the device identifier.
- **Improved command reliability** — Communication between the plugin and your vacuum is now more dependable. `MQTTClient` and `LocalClient` now use `tryResolve` for better response tracking, reducing missed or dropped commands.
- **Broader protocol support** — The plugin now handles multiple device communication protocols more cleanly, improving compatibility across different Roborock models (including B01 series devices). Introduced `V1ResponseBroadcaster`, `B01ResponseBroadcaster`, and `ResponseBroadcasterFactory` to dynamically select the correct handler based on protocol version.
- **Device status retrieval** — Added support for fetching device status from additional protocol versions, enabling more accurate state reporting. `Q7MessageDispatcher` now supports `getDeviceStatus` for retrieving device status properties.

### Added

- Added Buy Me a Coffee badge for project funding support.

### Internal

- Refactored response handling into protocol-specific components (`V1PendingResponseTracker`, `B01PendingResponseTracker`) for better maintainability.
- Refactored `MessageDispatcherFactory` to support new protocol versions with improved error handling; removed unused `protocolCalculator` module.
- Added comprehensive unit tests for `B01ResponseBroadcaster`, `B01PendingResponseTracker`, and `MessageDispatcherFactory`.

<a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174"></a>

---

## [1.1.4-rc05] - 2026-02-17

### Improvements

- Reduced unnecessary API polling — devices with active real-time connections no longer trigger periodic data requests, improving responsiveness and lowering network overhead.
- The "Vacuum then Mop" clean mode is now only shown on devices that support it, giving a more accurate mode list per device.
- Dock station errors (e.g., water tank empty, dust bin full, brush jammed) are now reported through Matter operational state, so your smart home controller can display them.
- Plugin status notifications are now more reliable — if the primary notification channel is unavailable, messages fall back gracefully to alternative channels.
- Device connection retry logic is now more tolerant of slow networks, reducing premature connection failures.
- Improved connection stability — the plugin now validates that a device is fully ready before sending commands, reducing failed requests after reconnects.
- Fixed a race condition during device disconnection that could cause unexpected reconnection loops.

### Bug Fixes

- Fixed an issue where MQTT commands could fail silently due to a missing protocol version on outgoing requests.
- Fixed an issue with the npm publish workflow that caused provenance signing errors during release.

### Internal

- Strengthened type safety across platform runner lifecycle management.
- Expanded and updated unit test coverage across connection, communication, and platform modules.

---

## [1.1.4-rc04] - 2026-02-16

### Added

- `LocalPingResponseListener` for local network ping response handling.
- Unit tests for `LocalPingResponseListener` and `cleanModeUtils`.
- Room mapping validation in `Q10MessageDispatcher` tests.

### Changed

- Improved connection handling in `MQTTClient` and `LocalNetworkClient`.
- Renamed `PingResponseListener` to `LocalPingResponseListener`.
- Updated protocol version management.

### Fixed

- Checkout specific release tag in publish workflow to resolve sigstore provenance error.

---

## [1.1.3-rc05] - 2026-01-31

### Changed

- Bumped version to `1.1.3-rc05`.
- Updated `matterbridge-roborock-vacuum-plugin.schema.json` and `matterbridge-roborock-vacuum-plugin.config.json` to the new version.
- Updated `buildpackage` script to use `matterbridge-roborock-vacuum-plugin-1.1.3-rc05.tgz`.
- Updated docs and internal references.

---

## [1.1.0-rc15] - 2025-07-26

### Changed

- Refactor codebase.
- Correct LocalNetworkClient connecting process.
- Update and fix unit tests.
- Various lint fixes.

## [1.1.0-rc14] - 2025-07-26

### Added

- Initialize sync device status via MQTT.

## [1.1.0-rc13] - 2025-07-25

### Added

- More unit tests.
- Increased unit test coverage.

### Fixed

- Several bugs related to socket connection issues.
- Improve reconnect logic and cleaning status reporting.

## [1.1.0-rc11] - 2025-07-22

### Fixed

- Unable to get room from `get_room_mapping`.
- Can not get room from `get_multi_maps_list`.

## [1.1.0-rc10] - 2025-07-22

### Fixed

- Stop retrying to connect socket when exceeding retry count.
- Lint and unit test updates.

## [1.1.0-rc09] - 2025-07-20

### Fixed

- Do not re-connect MQTT unnecessarily.
- Reconnect when socket or MQTT is unexpectedly disconnected.

### Enhanced

- Save user data for subsequent logins.
- Unit test improvements.

## [1.1.0-rc07] - 2025-07-17

### Changed

- Enable server mode fixes.
- Improved error logging when plugin can't connect to device.

## [1.1.0-rc06] - 2025-07-16

### Fixed

- Can not start plugin when server mode is disabled.

## [1.1.0-rc04] - 2025-07-16

### Added

- Unit tests.
- GitHub Actions improvements.

---

**Note:** This changelog includes only the most recent 30 commits. For the full commit history, view more on [GitHub](https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/commits?sort=updated&direction=desc).
