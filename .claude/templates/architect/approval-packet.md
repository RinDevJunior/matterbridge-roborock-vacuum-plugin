# approval-packet.html: how to fill the template

1. Read `.claude/templates/approval-packet.template.html`.
2. Write a copy to `workspace/<short-task-description>/approval-packet.html`, replacing every `<!--{{...}}-->` marker:
   - `<!--{{TASK_TITLE}}-->` (two places — `<title>` and `<h1>`) → the plain task name.
   - `<!--{{COMPLEXITY}}-->` → `low` | `medium` | `high`.
   - `<!--{{SLOT_BRIEF}}-->` → the business brief as HTML: one `<h3>` per brief section with `<p>` / `<ul class="keys"><li>` content, keeping the plain-language wording from `business-brief.md`.
   - `<!--{{SLOT_CHANGEMAP}}-->` → the exact `<pre class="mermaid">…</pre>` block from `change-map.md`, then a `<div class="legend">` (new / changed / removed) and a short `<p>` of notes. If the change map was skipped, put a single `<p>` saying so.
   - `<!--{{SLOT_PLAN}}-->` → a `<div class="tablewrap"><table>` of Files to Modify / Create (file → what changes) plus a `<ul class="keys">` of the implementation steps.
   - `<!--{{SLOT_TESTS}}-->` → a `<ul class="keys">` of the Cases to Cover from `test-plan.md`, or a `<p>` noting "No test step in this cycle" when `test-plan.md` was skipped.
3. Add no external assets — the page must stay self-contained (the template already is). Only `<pre class="mermaid">` blocks render as diagrams; keep everything else as ordinary HTML.
