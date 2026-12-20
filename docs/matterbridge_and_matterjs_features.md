# Matterbridge & matter.js — Current Feature Overview

Research snapshot for the two upstream projects this plugin depends on. Sources: their public READMEs and docs on GitHub (fetched 2026-12-20). Not a description of this plugin's own code.

- Matterbridge: https://github.com/Luligu/matterbridge (npm `matterbridge`, latest `3.11.8`; this plugin targets `^3.11.1`)
- matter.js: https://github.com/matter-js/matter.js (npm `@matter/main`; Matterbridge's `@matterbridge/core` currently pins `0.18.2`)

## Matterbridge — what it does today

Matterbridge is a **Matter plugin manager**: it exposes a Matter bridge device that any Matter ecosystem (Apple Home, Google Home, Alexa, SmartThings, Home Assistant, Gladys Assistant, etc.) can pair with, and loads third-party "plugins" (like this one) that each expose their own devices through it.

### Core runtime
- Two bridging modes: `--bridge` (Matterbridge exposes one combined bridge device) and `--childbridge` (each plugin is paired/exposed individually).
- Web frontend (default `http://<host>:8283`, IPv4 + IPv6) for pairing, device management, log viewing, config editing, and plugin install/add/remove/enable/disable — all doable without the CLI.
- CLI flags: `--bridge`, `--childbridge`, `--frontend [port]`, `--bind [address]`, `--ssl`/`--tls`, `--mtls` (mutual TLS), `--add`/`--remove`/`--enable`/`--disable [plugin]`, `--reset [plugin]`, `--factoryreset`, `--delay`/`--fixed_delay` (startup race-condition workaround), `--help`, `--version`.
- Runs as a standalone process (no hub/dedicated machine needed) on Linux, macOS, Windows; lightweight enough for ~512MB-memory Linux boxes.
- Install methods: npm global install, Docker, Nginx reverse proxy, Linux `systemctl`, Windows Task Scheduler, macOS `launchctl`, Podman, Home Assistant add-on.
- HTTPS/TLS for the frontend via `.matterbridge/certs` (PEM or PKCS#12), with optional mTLS client-certificate auth.
- Backup/restore via the frontend (zip of `~/.matterbridge`, `~/Matterbridge`, `~/.mattercert`).
- Debug logging (separate `matterbridge.log` / `matter.log`), downloadable from the frontend, plus regex search (`/pattern/`) in the log viewer.
- Second/multiple controller pairing via "turn on pairing mode" in the frontend.
- Plugin development model: plugins extend provided base classes (`AccessoryPlatform` = 1 device, `DynamicPlatform` = many devices, up to Apple Home's 150-accessory bridge limit); project explicitly aims to ease porting Homebridge plugins.
- npm monorepo structure: thin top-level `matterbridge` package re-exporting scoped packages — `@matterbridge/core` (runtime, frontend/backend, endpoints/clusters/behaviors), `@matterbridge/thread` (worker-thread manager: update checks, command spawning, archiving), `@matterbridge/dgram` (UDP/mDNS/CoAP networking), `@matterbridge/utils`, `@matterbridge/types`, `@matterbridge/test-utils`.
- In-progress evolution to a multi-threaded architecture (isolated worker threads per plugin in childbridge mode, in-place plugin updates without restarting Matterbridge); several maintenance tasks already run as worker threads (update checks, docker update checks, system check, spawn/archive commands, global `node_modules` check).

### Ecosystem compatibility notes (from the README, as currently documented)
- Apple Home: robot vacuum (`rvc`) device type only supported as a single non-bridged device, or as the only device in a bridge; cannot be a composed device; appliance device types unsupported entirely.
- Alexa: ~50 bridged devices per connection cap; several device types unsupported (appliances, energy/EVSE/solar, water devices, media players, some sensors); cover tilt unsupported (lift only).
- Google Home: known commissioning issues on Android (country-code bug) and iOS; thermostat F→C conversion bug tracked upstream.
- Home Assistant: currently the only controller supporting all of Matter 1.2/1.3/1.4 device types, per the README.
- SmartThings, eWeLink: reported working; eWeLink requires port 5540 for commissioning.

### First-party and community plugins (what the manager currently hosts)
Official examples: Shelly, Zigbee2MQTT, Somfy Tahoma, Home Assistant, Webhooks, BTHome, Security (alarm-panel style with preconfigured modes/setters/triggers/alerts), iRobot, plus accessory/dynamic platform examples and Eve-history example plugins (door/motion/energy/weather/room).
Community plugins include this repo's own Roborock plugin, plus Dyson, AEG, Airthings, Daikin, Wyze vacuum (and a maintained fork), Litetouch, Roomba, Elgato, myIO, Ambientika, Fujitsu Airstage/FGLair, and others.

## matter.js — what it does today

matter.js is a TypeScript/JavaScript implementation of the full Matter protocol — the library Matterbridge is built on (`@matterbridge/core` depends on `@matter/main`).

### What it lets you build
- Matter **devices and bridges** (what Matterbridge/this plugin use it for).
- Matter **controllers**, including post-commissioning BLE-based control, with both strongly-typed cluster access and generic/dynamic cluster & attribute access.
- Rapid prototyping/testing tooling, and an interactive CLI **Matter Shell** (`@matter/nodejs-shell`) for ad-hoc controller testing.
- Code-generated, fully-typed models for Matter clusters and device types, kept in sync with the spec via an internal codegen pipeline.

### Protocol/version support
- Tracks Matter spec revisions release-by-release; current `main` implements **Matter 1.6.1** (history: 1.0 → 0.7.0, 1.1 → 0.8–0.9, 1.3 → 0.10+, 1.4 → 0.13+, 1.4.1 → 0.14+, 1.4.2 → 0.16+, 1.5.1 → 0.17.0–0.17.4, 1.6 → 0.17.5+, 1.6.1 → 0.18.0+; 1.2 and 1.5 were skipped).
- **Not yet implemented** (per their own compatibility doc, as of this snapshot): group persistence for controllers, UDC (User-Directed Commissioning), NFC/WPAF commissioning, the GeneralCommissioning Terms & Conditions / enhanced-commissioning flow, and the AccessControl ARL feature.
- All clusters are supported at the low-level API today; not all have pre-built high-level "default" cluster logic yet (tracked in a separate `CLUSTER_DEFAULT_IMPLEMENTATIONS.md`).

### Package/runtime model
- Pure-JS base packages (no native deps) implement the core protocol; Node.js-specific native pieces (networking, crypto, storage, BLE) live in separate `@matter/nodejs` / `@matter/nodejs-ble` packages.
- BLE commissioning support (device + controller side) via the nodejs-ble package.
- Thread- and Wi-Fi-based network commissioning support (clusters + a documented workflow for Thread with the Controller/Shell).
- Device-type validation: checks each endpoint against its declared device type and reports deviations.
- Not Node.js-only by design — pluggable Network/Crypto/Storage/Time/BLE interfaces so other JS runtimes (documented: partial browser support, experimental/WIP React Native) can be targeted.
- npm monorepo (workspaces); `latest` and nightly `dev` npm release tags.

### Ecosystem compatibility (their own test matrix, "fully working" unless noted)
Apple Home, Google Home, Amazon Alexa, Tuya/SmartLife, Samsung SmartThings, LG ThinQ (minor glitches), Homey Pro, Home Assistant, OpenHAB, Aqara Hubs (from 0.12.3+), flic. Yandex Smart Home is not currently working (Yandex-side pairing restriction). Devices built on matter.js show up as "uncertified test devices" in these ecosystems since matter.js itself isn't CSA-certified — product certification is a separate, project-specific step.

### Not certified by itself
matter.js (the library, Shell app, and examples) is **not CSA-certified**; using it doesn't certify a product — CSA membership and per-product certification are required separately, though matter.js-based products have been certified before.

## Relationship between the two

`matterbridge` → `@matterbridge/core` → `@matter/main` (matter.js). Matterbridge is a plugin-manager layer on top of matter.js's device/bridge APIs; it does not reimplement Matter protocol logic itself.
