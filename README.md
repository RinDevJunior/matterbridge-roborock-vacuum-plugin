<p align="center">
  <img src="./logo.png" alt="Matterbridge Roborock Platform Plugin Logo" width="64" height="64" />
</p>

<h1 align="center">Matterbridge Roborock Platform Plugin</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/matterbridge-roborock-vacuum-plugin">
    <img src="https://img.shields.io/npm/v/matterbridge-roborock-vacuum-plugin/latest.svg" alt="npm version" />
  </a>
  <a href="https://www.npmjs.com/package/matterbridge-roborock-vacuum-plugin?activeTab=versions">
    <img src="https://img.shields.io/npm/v/matterbridge-roborock-vacuum-plugin/dev.svg" alt="npm dev version" />
  </a>
  <a href="https://www.typescriptlang.org/">
    <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="typescript" />
  </a>
  <a href="https://nodejs.org/api/esm.html">
    <img src="https://img.shields.io/badge/ESM-Node.js-339933?logo=node.js&logoColor=white" alt="esm" />
  </a>
  <a href="https://www.npmjs.com/package/matterbridge-roborock-vacuum-plugin">
    <img src="https://img.shields.io/npm/dt/matterbridge-roborock-vacuum-plugin.svg" alt="npm downloads" />
  </a>
  <a href="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/actions/workflows/publish.yml">
    <img src="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/actions/workflows/publish.yml/badge.svg" alt="nodejs ci" />
  </a>
  <a href="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/actions/workflows/codeql.yml">
    <img src="https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/actions/workflows/codeql.yml/badge.svg" alt="codeql" />
  </a>
  <a href="https://codecov.io/gh/RinDevJunior/matterbridge-roborock-vacuum-plugin">
    <img src="https://codecov.io/gh/RinDevJunior/matterbridge-roborock-vacuum-plugin/branch/main/graph/badge.svg" alt="Codecov" />
  </a>
  <a href="https://www.npmjs.com/package/matterbridge">
    <img src="https://img.shields.io/badge/powered%20by-matterbridge-blue" alt="powered by Matterbridge" />
  </a>
  <a href="https://github.com/prettier/prettier">
    <img src="https://img.shields.io/badge/styled_with-Prettier-f8bc45.svg?logo=prettier" alt="styled with prettier" />
  </a>
  <a href="https://github.com/oxc-project/oxc">
    <img src="https://img.shields.io/badge/linted_with-oxlint-2B3C5A.svg" alt="linted with oxlint" />
  </a>
  <a href="https://www.npmjs.com/package/node-ansi-logger">
    <img src="https://img.shields.io/badge/powered%20by-node--ansi--logger-blue" alt="powered by node-ansi-logger" />
  </a>
</p>

---

**Matterbridge Roborock Platform Plugin** is a dynamic platform plugin for [Matterbridge](https://www.npmjs.com/package/matterbridge) that integrates Roborock vacuums into the Matter ecosystem, enabling control via Apple Home and other Matter-compatible apps.

> ⭐ If you find this project useful, please consider starring the repository on GitHub:  
> [https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin](https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin)

---

### ⚠️ Important Notes

Requires matterbridge@3.11.8

- **Matterbridge must be run in child bridge mode** for proper operation.
- **By default, one Matterbridge instance supports one Roborock vacuum.**
  If you have more than one vacuum, you can either:
  - Run separate Matterbridge instances (one per vacuum), or
  - Turn on **Add each vacuum as its own Matter device** in **Your vacuums** — this allows a single Matterbridge instance to host multiple vacuums at once.
- To control which device(s) are exposed, add their **DUID(s)** to **Only use these vacuums** in **Your vacuums**. If the list is empty, all supported devices are exposed (limited to one unless **Add each vacuum as its own Matter device** is on).

  More details available here: [Discussion #264](https://github.com/Luligu/matterbridge/discussions/264)

---

### 🆔 How to Get Your DUID

To get the **DUID** for your devices, you have three options:

**Option 1: Pick from the list in Matterbridge (recommended)**

1. Open the plugin configuration and go to **Only use these vacuums** in **Your vacuums**.
2. Click the **+ / Add a device from the list** button and choose the vacuum(s).
3. Click **Save**.

The list shows your vacuums after the first successful login and restart.

**Option 2: From Matterbridge Logs**

1. **Start Matterbridge** with the plugin enabled.
2. **Watch the Docker console logs directly** (not the Matterbridge UI logs, as they may be truncated).
3. Look for the log message that says:
   ```text
   Initializing - devices: [...]
   ```

**Option 3: From the Roborock App**

1. Open the **Roborock app** on your phone.
2. Go to your **Device**.
3. Tap **Settings** > **Product Info**.
4. Find the **DID** field. The value will look like `rr_xxxxxxx`.
5. **Remove the `rr_` prefix** from the DID value. The remaining string is your DUID.

#### Verification code login

With the **Email code** authentication method:

1. Press **SEND CODE** to email a 6-digit code to your Roborock account.
2. Enter the emailed code in the field next to **VERIFY**, then press **VERIFY**. This logs in and saves your settings.
3. Restart Matterbridge once.

#### Troubleshooting buttons

- **RE-LOGIN** (Roborock account): deletes the saved Roborock login now. Restart Matterbridge and the plugin logs in again.
- **CLEAR STORAGE** (Troubleshooting): deletes all data the plugin saved and removes its devices. Restart Matterbridge, then log in again.

Upgrading: the old "Force Authentication" and "Clear Storage On Startup" switches are gone. If one was on, it runs once at the next start and is then removed from your settings.

Upgrading: settings are now grouped into new sections and the "Enable advanced features" switch is gone. Your saved values move automatically at the first start. A feature that was off stays off.

#### Email notifications

- **SEND TEST EMAIL** (Email notifications): sends one test email now, using the values on the page. You do not need to save first. A success or failure message is shown.
- The plugin no longer sends a test email at every start.
- **Check for updates every (seconds)** has a minimum of 30 seconds. A lower saved value is raised to 30 seconds, and the log shows one warning.
- **Region** now shows names (United States / Americas, Europe, China, Russia). Saved values are unchanged.

---

### 🚧 Project Status

- **Under active development**
- Requires **`matterbridge@3.11.8`**

---

### ➡️ [See Supported & Tested Roborock Devices](./docs/README_SUPPORTED.md)

📋 **Apple Home ↔️ Roborock Clean Mode Mapping:**  
For a detailed table of how Apple Home clean modes map to Roborock settings, see 👉 [Apple Home ↔️ Roborock Clean Mode Mapping](./docs/README_CLEANMODE.md)

---

### 📦 Prerequisites

- A working installation of [Matterbridge](https://github.com/Luligu/matterbridge)
- Compatible Roborock vacuum model (not all models supported yet)

**Developers:** see [README_DEV.md](./docs/README_DEV.md) (build, tests, AI tooling for Claude Code & Cursor).

---

### ⚙️ Matterbridge setting

<div align="center">
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_6.PNG" alt="Matterbridge Configuration Screenshot" style="border-radius: 8px; max-width: 100%; box-shadow: 0 4px 12px rgba(0,0,0,0.1);" />
</div>

---

### 💬 Need Help?

🛠️ **Reporting an Issue**  
Before opening an issue, please make sure to read the instructions here:  
[📄 How to Report an Issue](./docs/README_REPORT_ISSUE.md)

💬 **Community Support**  
Join our Discord for support, updates, and community discussions:  
👉 [Join the Matterbridge Roborock Discord](https://discord.gg/favqExHGn4)

---

### 🧱 Built With

This plugin is built on top of the official dynamic platform example:  
🔗 [matterbridge-example-dynamic-platform](https://github.com/Luligu/matterbridge-example-dynamic-platform)

---

### 📸 Screenshot

<p align="center">
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_1.PNG" alt="Screenshot1" width="292" height="633" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_2.PNG" alt="Screenshot2" width="292" height="633" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_3.PNG" alt="Screenshot3" width="292" height="633" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_4.PNG" alt="Screenshot4" width="292" height="633" />
  <img src="https://raw.githubusercontent.com/RinDevJunior/matterbridge-roborock-vacuum-plugin/main/screenshot/IMG_5.PNG" alt="Screenshot5" width="292" height="633" />
</p>
