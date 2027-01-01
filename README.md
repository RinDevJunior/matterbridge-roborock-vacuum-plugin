<p align="center">
  <img src="./logo.png" alt="Matterbridge Roborock Platform Plugin logo" width="120" />
</p>

<h1 align="center">Matterbridge Roborock Platform Plugin</h1>

<p align="center">
  Control your Roborock vacuum in Apple Home and other Matter apps, through Matterbridge.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/matterbridge-roborock-vacuum-plugin"><img src="https://img.shields.io/npm/v/matterbridge-roborock-vacuum-plugin/latest?style=flat-square&label=npm" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/matterbridge-roborock-vacuum-plugin?activeTab=versions"><img src="https://img.shields.io/npm/v/matterbridge-roborock-vacuum-plugin/dev?style=flat-square&label=npm%20dev" alt="npm dev version" /></a>
  <a href="https://www.npmjs.com/package/matterbridge-roborock-vacuum-plugin"><img src="https://img.shields.io/npm/dt/matterbridge-roborock-vacuum-plugin?style=flat-square" alt="npm downloads" /></a>
  <a href="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/actions/workflows/publish.yml"><img src="https://img.shields.io/github/actions/workflow/status/RinDevJunior/matterbridge-roborock-vacuum-plugin/publish.yml?style=flat-square&label=publish" alt="publish CI status" /></a>
  <a href="https://codecov.io/gh/RinDevJunior/matterbridge-roborock-vacuum-plugin"><img src="https://img.shields.io/codecov/c/github/RinDevJunior/matterbridge-roborock-vacuum-plugin/main?style=flat-square" alt="Codecov coverage" /></a>
  <a href="https://discord.gg/favqExHGn4"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Join our Discord" /></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#supported-devices">Supported devices</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#help">Help</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_1.PNG" alt="Vacuum ready in Apple Home, with the Vacuum, Mop and Vacuum & Mop mode picker" width="30%" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_2.PNG" alt="Vacuum cleaning the bedroom, with pause and Send to Dock controls" width="30%" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_4.PNG" alt="Selecting which rooms to clean" width="30%" />
</p>

<details>
<summary>More screenshots</summary>

<p align="center">
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_3.PNG" alt="Battery level, Play Sound to Locate and automations" width="30%" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_5.PNG" alt="Menu with Quick, Deep Clean and Automatic options" width="30%" />
</p>

</details>

## What you can do

| Feature                          | Details                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| Control cleaning                 | Start, pause and send the vacuum to the dock.                                             |
| Choose a clean mode              | Vacuum, Mop, or Vacuum & Mop.                                                             |
| Clean rooms                      | Pick the rooms you want to clean.                                                         |
| Check and find                   | See the battery level and play a sound to locate the vacuum.                              |
| Routines (optional)              | Show your Roborock app routines as extra rooms.                                           |
| Floor maps and errors (optional) | Use multiple floor maps. Show vacuum and dock errors in your Home app.                    |
| Email alerts (optional)          | Get an email when a vacuum connects, disconnects, goes offline or has a connection error. |

## Requirements

Requires matterbridge@3.11.8

- A working installation of [Matterbridge](https://github.com/Luligu/matterbridge)
- A compatible Roborock vacuum model (not all models are supported yet)
- Node.js 22.13 or newer 22.x, 24.x, or 26.x

> [!IMPORTANT]
> **Matterbridge must be run in child bridge mode** for proper operation.

<p align="center">
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_6.PNG" alt="Matterbridge settings page with Childbridge mode selected" />
</p>

## Quick start

### Install

1. Open the Matterbridge web page. In the **Install plugins** panel, click the search icon ("Search on npm the plugin to install").
2. Find `matterbridge-roborock-vacuum-plugin` in the list, select it, then click **Install**.
3. When the install is complete, restart Matterbridge when it asks you to. This activates the plugin.

### Log in

1. Open the plugin settings and enter your Roborock account. Choose the **Email code** authentication method.
2. Press **SEND CODE** to email a 6-digit code to your Roborock account.
3. Enter the code in the field next to **VERIFY**, then press **VERIFY**. This logs in and saves your settings.
4. Click **Save** to close the settings, then restart Matterbridge when it asks you to.

### Pair with your Home app

1. Wait until the plugin has finished starting.
2. Click the QR code icon in the Matterbridge web page. Where it is depends on **Add each vacuum as its own Matter device**:
   - Off (default): next to the plugin in the **Plugins** panel. One code for the plugin.
   - On: next to the vacuum's serial number in the **Devices** panel. One code for each vacuum.
3. Scan the code with Apple Home or another Matter app.

## Configuration

### One or several vacuums

**By default, one Matterbridge instance supports one Roborock vacuum.** If you have more than one vacuum, you can either:

- Run separate Matterbridge instances (one per vacuum), or
- Turn on **Add each vacuum as its own Matter device** in **Your vacuums**. This allows a single Matterbridge instance to host multiple vacuums at once.

More details: [Discussion #264](https://github.com/Luligu/matterbridge/discussions/264)

### Choose which vacuums to use (DUID)

To control which devices are exposed, add their **DUID(s)** to **Only use these vacuums** in **Your vacuums**. If the list is empty, all supported devices are exposed (limited to one unless **Add each vacuum as its own Matter device** is on).

There are three ways to get your DUID.

**Pick from the list in Matterbridge (recommended)**

1. Open the plugin configuration and go to **Only use these vacuums** in **Your vacuums**.
2. Click the **+ / Add a device from the list** button and choose the vacuum(s).
3. Click **Save**.

The list shows your vacuums after the first successful login and restart.

<details>
<summary>From the Matterbridge logs</summary>

1. **Start Matterbridge** with the plugin enabled.
2. **Watch the Docker console logs directly** (not the Matterbridge UI logs, as they may be truncated).
3. Look for the log message that says:

   ```text
   Initializing - devices: [...]
   ```

</details>

<details>
<summary>From the Roborock app</summary>

1. Open the **Roborock app** on your phone.
2. Go to your **Device**.
3. Tap **Settings** > **Product Info**.
4. Find the **DID** field. The value will look like `rr_xxxxxxx`.
5. **Remove the `rr_` prefix** from the DID value. The remaining string is your DUID.

</details>

### Email notifications

Email alerts are optional. Turn on **Send me email alerts** and fill in your email server settings.

**SEND TEST EMAIL** sends one test email now, using the values on the page. You do not need to save first. A success or failure message is shown.

## Supported devices

- [Supported and tested Roborock devices](./docs/README_SUPPORTED.md). The Q10 series (`roborock.vacuum.ss07`) is partially supported.
- [Apple Home and Roborock clean mode mapping](./docs/README_CLEANMODE.md): how Apple Home clean modes map to Roborock settings.

## Troubleshooting

| Button                              | What it does                                               | What to do next                                 |
| ----------------------------------- | ---------------------------------------------------------- | ----------------------------------------------- |
| **RE-LOGIN** (Roborock account)     | Deletes the saved Roborock login now.                      | Restart Matterbridge. The plugin logs in again. |
| **CLEAR STORAGE** (Troubleshooting) | Deletes all data the plugin saved and removes its devices. | Restart Matterbridge, then log in again.        |

<details>
<summary>Upgrading from an older version</summary>

- The old "Force Authentication" and "Clear Storage On Startup" switches are gone. If one was on, it runs once at the next start and is then removed from your settings.
- Settings are now grouped into new sections and the "Enable advanced features" switch is gone. Your saved values move automatically at the first start. A feature that was off stays off.
- The plugin no longer sends a test email at every start.
- **Check for updates every (seconds)** has a minimum of 30 seconds. A lower saved value is raised to 30 seconds, and the log shows one warning.
- **Region** now shows names (United States / Americas, Europe, China, Russia). Saved values are unchanged.

</details>

## Help

- **Report an issue:** before you open one, please read [How to report an issue](./docs/README_REPORT_ISSUE.md).
- **Community support:** [join the Matterbridge Roborock Discord](https://discord.gg/favqExHGn4) for support, updates and discussions.

## Contributing

This project is under active development. Developers: see [README_DEV.md](./docs/README_DEV.md) (build, tests, AI tooling for Claude Code and Cursor).

## Built with

This plugin is built on top of the official dynamic platform example: [matterbridge-example-dynamic-platform](https://github.com/Luligu/matterbridge-example-dynamic-platform).

<p>
  <a href="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/actions/workflows/codeql.yml"><img src="https://img.shields.io/github/actions/workflow/status/RinDevJunior/matterbridge-roborock-vacuum-plugin/codeql.yml?style=flat-square&label=CodeQL" alt="CodeQL status" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://nodejs.org/api/esm.html"><img src="https://img.shields.io/badge/ESM-Node.js-339933?style=flat-square&logo=node.js&logoColor=white" alt="ESM" /></a>
  <a href="https://www.npmjs.com/package/matterbridge"><img src="https://img.shields.io/badge/powered%20by-matterbridge-blue?style=flat-square" alt="powered by Matterbridge" /></a>
  <a href="https://github.com/prettier/prettier"><img src="https://img.shields.io/badge/styled_with-Prettier-f8bc45?style=flat-square&logo=prettier" alt="styled with Prettier" /></a>
  <a href="https://github.com/oxc-project/oxc"><img src="https://img.shields.io/badge/linted_with-oxlint-2B3C5A?style=flat-square" alt="linted with oxlint" /></a>
  <a href="https://www.npmjs.com/package/node-ansi-logger"><img src="https://img.shields.io/badge/powered%20by-node--ansi--logger-blue?style=flat-square" alt="powered by node-ansi-logger" /></a>
</p>

---

<p align="center">
  If you find this project useful, please consider
  <a href="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin">starring the repository on GitHub</a>.
</p>

<p align="center">
  <a href="https://www.buymeacoffee.com/rinnvspktr" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/default-orange.png" alt="Buy Me A Coffee" height="41" width="174" /></a>
</p>

<p align="center">
  <a href="./LICENSE">Apache 2.0 license</a>
</p>
