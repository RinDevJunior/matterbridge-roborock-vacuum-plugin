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

1. Open the plugin settings and enter your Roborock account. Leave **Roborock account region** on **Automatic**. Choose the **Email code** authentication method.
2. Press **SEND CODE** to email a 6-digit code to your Roborock account.
3. Enter the code in the field next to **VERIFY**, then press **VERIFY**. This logs in and saves your email, region and authentication method. The settings stay open.
4. Click **Confirm** to close the settings and save any other changes, then restart Matterbridge when it asks you to. If you closed the settings with **Cancel** instead, reload the web page before you open them again.

To use your password instead, choose **Password** in step 1, type it, press **LOG IN**, then continue with step 4.

After you log in and restart, the settings show **Logged in as** with your email and hide the code and password steps. Change the email or region to see them again. They also stay visible if the saved login no longer works after a restart.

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

### Choose which vacuums to use

You can pick your vacuums by name in the plugin settings. Log in and restart Matterbridge once first. Before that, you see a short note instead of the vacuum list.

1. Open the plugin settings and go to **Your vacuums**.
2. Open the dropdown and tick the vacuum(s).
3. To use more than one, also turn on **Add each vacuum as its own Matter device**.
4. Click **Confirm**, then restart Matterbridge. If the list is not there after a restart, reload the page.

If you tick nothing, the plugin uses all supported vacuums, or only one when **Add each vacuum as its own Matter device** is off.

Choices saved by an older version still work. A saved vacuum that is no longer in your account is listed as unknown; untick it to remove it.

### Email notifications

Email alerts are optional. Turn on **Send me email alerts** and pick your **Email provider**.

- **Gmail** or **iCloud**: the server settings are filled in for you. Enter the recipient, your email address as the username, and an app password (an app-specific password for iCloud). Your normal password will not work.
- **Other**: fill in your email server's host, port and TLS yourself.

**SEND TEST EMAIL** sends one test email now, using the values on the page. You do not need to save first. A success or failure message is shown.

## Status page

The plugin has its own page in Matterbridge. It is off by default. To turn it on, open the plugin settings, turn on **Enable the plugin web page** under **Advanced and experimental** and click **Confirm**. While it is off, the page button stays visible because Matterbridge shows it, but the page has no data and runs no commands.

Open it with the page button of this plugin in the plugin list.

It shows each vacuum with its state, battery, connection and last error, the rooms of each floor, and a report you can copy into a GitHub issue. These three tabs only read: they change nothing.

The Terminal tab runs the commands of the [command-line tool](./docs/README_CLI.md#in-the-plugin-page) inside the running plugin. Type `help` to see them. Some act on your vacuum: `start`, `stop`, `pause`, `resume`, `ping` and `custom`, and `custom` can change or erase its settings. For a public GitHub issue, copy only the answer of `diagnose`, because the other answers can show your vacuum names.

Before you turn the page on:

- Set a password in Matterbridge first. Without one, anyone on your network can read this information and run these commands.
- A password does not stop every attack: while Matterbridge is open in your browser, a harmful website may be able to reach it through your browser. Turn the page off when you do not need it, and close Matterbridge when you are done.
- Opening Matterbridge over HTTPS (its `--ssl` option) makes this attack much harder.

## Supported devices

- [Supported and tested Roborock devices](./docs/README_SUPPORTED.md). The Q10 series (`roborock.vacuum.ss07`) is partially supported.
- [Apple Home and Roborock clean mode mapping](./docs/README_CLEANMODE.md): how Apple Home clean modes map to Roborock settings.

## Troubleshooting

| Button                              | What it does                                                                 | What to do next                                 |
| ----------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------- |
| **RE-LOGIN** (Roborock account)     | Deletes the saved Roborock login now (shown when a login is saved).          | Restart Matterbridge. The plugin logs in again. |
| **CLEAR STORAGE** (Troubleshooting) | Type CLEAR first. Deletes all data the plugin saved and removes its devices. | Restart Matterbridge, then log in again.        |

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
