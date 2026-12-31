# Local Matterbridge: check the settings page and read logs

For the main session. Subagents follow `.claude/instructions/shared-rules.md` as well.

## Ground rules

- **Look, don't press.** SEND CODE, VERIFY, RE-LOGIN, CLEAR STORAGE, SEND TEST EMAIL and CONFIRM change the account, storage or config. Press them only when the user asks for that action. Close the popup with CANCEL.
- **Starting:** if no Matterbridge is running, you may start one in a background shell (see below). **Never stop or restart one that is already running** without the user's approval. Subagents still need approval for any live run.
- **Secrets:** the popup, the config file and the logs hold email, password, SMTP and device details. Mask them in chat and never commit screenshots or logs.

## Where things are

| What                                               | Where                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| Web UI                                             | `http://localhost:8283`                                            |
| Saved plugin config                                | `~/.matterbridge/matterbridge-roborock-vacuum-plugin.config.json`  |
| Matterbridge log (written when `fileLogger` is on) | `~/.matterbridge/matterbridge.log`                                 |
| Matter protocol log                                | `~/.matterbridge/matter.log`                                       |
| Settings schema                                    | `matterbridge-roborock-vacuum-plugin.schema.json` in the repo root |

## Is it running, and which code?

```bash
curl -s -o /dev/null -w 'http %{http_code}\n' --max-time 5 http://localhost:8283
pgrep -fl 'matterbridge.*-childbridge'
```

The running process loads `dist/` as it was when it started, so a source change needs a build and a restart. A schema change only needs a page refresh if Matterbridge was started with `ROBOROCK_SCHEMA_WATCH=1`.

## Build

| Command                  | When                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build:local:ci` | Full build: clean, reinstall dependencies, link Matterbridge, compile, register the plugin (`matterbridge -add`). Use it for a fresh clone, after dependency changes, or when the plugin is missing in the UI. |
| `npm start`              | Already compiles with `tsc` first, so a plain source change needs no separate build.                                                                                                                           |

Do not run `build:local:ci` while Matterbridge is running: it deletes `dist/` and `node_modules/`.

## Start

1. Check that none is running (`pgrep` above prints nothing and `curl` fails). If one is running, use it; to load new code, ask the user to restart it.
2. Build if needed (table above).
3. Start it with the Bash tool and `run_in_background: true`, so it keeps running:

```bash
ROBOROCK_SCHEMA_WATCH=1 npm start
```

4. Wait until the web UI answers, then check the log for errors:

```bash
for i in $(seq 60); do curl -s -o /dev/null --max-time 2 http://localhost:8283 && break; sleep 2; done   # gives up after about 2 minutes
```

If it does not come up, read the background task's output (a `tsc` error stops the start). Tell the user you started it. It logs in with their saved account and talks to their real devices.

5. **Stop** only the one you started, with `TaskStop` on its task id, when the user is done or asks.

## Open the settings popup in Safari (macOS)

Safari's own MCP server (`safaridriver --mcp`) is driven by two helpers in `.claude/tools/safari/`. Do not use `safaridriver -p <port>`: creating a session timed out.

Pick a state folder outside the repo (`mktemp -d`). Start the helper with the Bash tool and `run_in_background: true`, so Claude Code stops it on exit (no `nohup` or `&`):

```bash
python3 -I .claude/tools/safari/daemon.py <state-folder>
```

Then, in a normal call:

```bash
S=<state-folder>
c() { python3 -I .claude/tools/safari/call.py "$S" "$@"; }

c create_tab '{"url":"http://localhost:8283"}'
c set_viewport_size '{"width":1280,"height":1000}'
sleep 5
```

Each Bash call starts a new shell, so repeat `S=<that folder>` and `c()` in later calls.

Open the popup. Select the button by its label: Remove and Disable sit next to it.

```bash
cat >"$S/open.json" <<'JSON'
{"expression":"const row=[...document.querySelectorAll('tr')].find(r=>r.innerText.includes('matterbridge-roborock-vacuum-plugin')&&r.querySelector('[aria-label=\"Plugin config\"]')); if(!row) return 'row not found'; row.querySelector('[aria-label=\"Plugin config\"]').click(); return 'clicked'"}
JSON
c evaluate_javascript "$(cat "$S/open.json")"
```

Read and scroll it (the popup is `[role=dialog]` and scrolls inside):

```bash
c evaluate_javascript '{"expression":"const d=document.querySelector(\"[role=dialog]\"); return d ? d.innerText : \"no dialog\""}' 6000
c evaluate_javascript '{"expression":"const d=document.querySelector(\"[role=dialog]\"); const s=[d,...d.querySelectorAll(\"*\")].find(e=>e.scrollHeight>e.clientHeight+100&&/auto|scroll/.test(getComputedStyle(e).overflowY)); s.scrollTop+=650; return s.scrollTop"}'
c screenshot '{}'    # prints the path of the saved PNG; Read it
```

Close it, and stop the helper when done:

```bash
c evaluate_javascript '{"expression":"[...document.querySelectorAll(\"[role=dialog] button\")].find(e=>e.innerText.trim()===\"CANCEL\").click(); return \"closed\""}'
```

Stop the helper with `TaskStop` on its task id. It also stops by itself after 30 idle minutes.

## Check the values

Compare the popup with the saved config and the schema. Fields hidden by another switch (for example Reachability Delay) only appear when that switch is on. `configVersion` is hidden on purpose.

## Read the log

- Use the `ReadLog` MCP tool (`filePath`, `keyword`), following the rule in `.claude/instructions/shared-rules.md`: the user gives the path and confirms the keyword. Never `Read` a whole log.
- Useful keywords: `Roborock`, `error|warn`, `onStart|onConfigure`, `migrat|Legacy`, `Schema reload`.
- Check the timestamps: the log file may be from an earlier run.
- To build, start and follow only matching lines: `scripts/watch-log.sh <keyword>`, only when none is running (it reinstalls dependencies).
