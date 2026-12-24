# Obsidian demo

![Better MD Diff in Obsidian: edit, inspect a deletion, restore one change, and undo](images/obsidian-demo.gif)

[Static preview](images/obsidian-demo.png) · [GIF file](images/obsidian-demo.gif)

This English-only GIF records **Better MD Diff 0.4.0 in desktop Obsidian**, not a browser imitation. There is no separate interactive demo page. The recording uses a newly generated vault, an independent app profile, and a real local Git repository. It does not use personal notes or an existing Obsidian profile.

## What it shows

1. Replace **universally** with **widely** in the editor. The panel identifies the precise text change.
2. Click the red **−1** deletion marker to locate **“Mr. Bennet replied that he had not.”** in the old text.
3. Review the native confirmation dialog and restore only that deletion. The word edit and added reading note remain.
4. Press **Ctrl+Z** in the editor to undo the restoration. Git HEAD and the index remain unchanged.

The omitted sentence and added note are prepared before capture. The word edit, deletion navigation, confirmation, restoration and native undo happen during the continuous recording. The source editor, diff panel and confirmation dialog are unmodified production UI; only supported display settings and the test workspace size are adjusted.

## Text and attribution

**Jane Austen, _Pride and Prejudice_ (1813), Chapter I.**

- [Source text, Chapter I](https://www.gutenberg.org/files/1342/1342-h/1342-h.htm#Chapter_I)
- [Bibliographic and public-domain status](https://www.gutenberg.org/ebooks/1342)
- [The excerpt used in the recording](../scripts/fixtures/pride-and-prejudice.md)

Project Gutenberg identifies this work as public domain in the USA. Only Austen’s opening text is used, not the edition’s illustrations or editorial material. A Markdown heading and line breaks are added for display, and the opening small-cap “IT” is normalized to “It”.

The **HEAD version contains the original wording** of the excerpt. “Widely”, the omitted reply, and the blockquoted reading note are deliberate demonstration edits, not Austen’s original text or a claim to improve it.

## Reproduce

Tested on Windows. Requirements: Node.js/Git and the project dependencies, an installed desktop Obsidian executable, Python 3.10+ with **Playwright** and **Pillow 10.1+**, and **FFmpeg**. Playwright connects to the owned Obsidian process; no separate Chromium download is needed.

```bash
npm ci
npm run build
python -m pip install playwright "Pillow>=10.1"
python scripts/record-demo.py --executable "C:/Users/YOU/AppData/Local/Obsidian/Obsidian.exe"
```

FFmpeg is resolved from `PATH`, or supplied with `--ffmpeg "/path/to/ffmpeg"`. The script always creates a fresh `.test-vault/demo-*/` directory and checks its vault identity before accessing note content. It commits only the generated excerpt in that temporary repository; it never commits or pushes this project. The owned app process is stopped on completion or failure.

Outputs:

- `docs/images/obsidian-demo.gif` — approximately 23 seconds, 1120 × 848, 8 fps, approximately 0.5 MiB; exact size/timing can vary between runs.
- `docs/images/obsidian-demo.png` — static preview from the same capture.
- `.test-vault/demo-*/report.json` — assertions, baseline identity, build hashes and media dimensions.
- `.test-vault/demo-*/raw/` and `frames.json` — original host frames and capture timestamps.
- `.test-vault/demo-*/captioned/` — the frames with English captions and click indicators.

The host is captured continuously at approximately eight frames per second, preserving elapsed time; these are not independently staged before/after screenshots. Captions and brief click rings are composited onto those frames. No note text, diff result or app control is painted into the recording. Source frames and timing evidence remain available for inspection. The script uses no external content in the scene, although Obsidian itself may perform its normal startup update checks.

Generation checks real editor content after each operation and confirms that HEAD and the Git index are unchanged. Existing published media is replaced only after the recording checks and GIF encoding pass. This demonstrates the current local build, not proof that it has been published to the community plugin catalog.

## Live Preview layout regression

The personal branch also has a geometry regression test. It creates an isolated Live Preview vault and samples the real editor on animation frames during typing, an external file update, and cursor navigation. It requires Python 3.10+ and Playwright, but not Pillow or FFmpeg.

```bash
npm run build
python scripts/check-editor-stability.py --executable "C:/Users/YOU/AppData/Local/Obsidian/Obsidian.exe"
python scripts/check-editor-stability.py --executable "C:/Users/YOU/AppData/Local/Obsidian/Obsidian.exe" --long-document
python scripts/check-editor-stability.py --executable "C:/Users/YOU/AppData/Local/Obsidian/Obsidian.exe" --deletion-count 1000
```

Before the fix, even a four-line baseline reproduced a **14px** change in source width and left edge when typing: the gutter occupied 18px without a deletion badge and 32px with one. Controls with `--condition no-markers` or `--condition disabled` measured 0px; `--condition no-follow` still measured 14px. The long-document fixture reproduced the same width change. These measurements did not reproduce a vertical cursor jump.

The gutter now reserves 32px throughout refreshes. Badge widths are bounded; large counts can be visually ellipsized, while their full count remains in the existing tooltip and accessible name. This avoids resizing the source without retaining stale interactive markers, delaying updates, or overriding native scrolling.

The regression checks source width/left-edge stability within 1px, plus current-row stability for the short-text input and external replacement. Cursor navigation deliberately allows vertical movement. It also waits for the diff to match the editor, verifies the intended text changes, and checks the full deletion label. External updates occur after an awaited editor save, so this is not a simultaneous unsaved-edit/AI-write conflict test.

The short, long, and 1000-line-deletion fixtures measured 0px source-width/left-edge changes after the fix. Real-host English and Chinese smoke tests also passed, including restoration, native undo, deletion navigation, and light/dark narrow-panel layouts. This does **not** establish that all Live Preview height changes are fixed: tables, lists, folds, images, other themes/plugins, and structural edits may need separate reproduction.

Evidence is written to ignored `.test-vault/stability-*/report.json`, `before.png`, and `after.png`. The script commits only its generated baseline in the temporary Git repository, never this project, and cleans up its owned host process. It does not install into a real vault or replace the published demo media.

## Personal compact-panel checks

The personal branch now groups navigation as **↑ Change 1 / 2 ↓**, puts statistics beside the filename, and moves the reading guide to a `?` button opening a native Obsidian dialog. The summary has a single divider rather than a framed card. Diff lines have softer backgrounds and more line spacing; existing font-size preferences, changed-word emphasis, source copying and restoration safeguards remain intact. No changes are filtered or automatically folded. The tab, ribbon and file-menu entry share the built-in `file-diff` document-plus/minus icon.

```bash
npm run check
PYTHONIOENCODING=utf-8 python scripts/host-smoke.py --executable "C:/Users/YOU/AppData/Local/Obsidian/Obsidian.exe" --language en
PYTHONIOENCODING=utf-8 python scripts/host-smoke.py --executable "C:/Users/YOU/AppData/Local/Obsidian/Obsidian.exe" --language zh
```

Checkpoint evidence (before the range-flag/color changes below): **217 automated tests**, **36 host checks per language**, **36 Chromium whitespace-layout cases**, and the long-document Live Preview stability regression passed. Reports are in `.test-vault/host-wnserqf1/` (English), `.test-vault/host-zvxtmovc/` (Chinese), `.test-vault/whitespace-3i3h8w2n/`, and `.test-vault/stability-ywhntwl2/`. These are generated fixtures, not personal notes.

The smoke test verifies all three icon placements, keyboard order and visible focus, guide close/Escape/focus return, pane cleanup, source copying, restoration/cancel/undo, and 280/440px layouts in both default themes. The ordinary change fixture has a 117.5px header; long names retain their full path in the tooltip, and scrolling the diff leaves the header in place. The stability fixture again measured 0px source-width/left-edge changes during typing and an external update. Larger font settings, custom themes and other plugins are not covered by this layout measurement.

### Block boundaries and active navigation

Each display block now has a complete 1px border, a 6px corner radius, a separate heading bar and a 20px gap from the next block. The heading identifies its context range (current lines, or HEAD lines for deletion-only content) and contained change count, without a separate block number; the selected block uses the theme accent. These are reading groups, not new action scopes: seven independent changes remain seven actions even when two share one of six display blocks. Nothing is folded or filtered, and copying across headings still produces only source rows.

Previous/next navigation centers the selected **change**, including its old/new rows when they fit. Oversized changes reveal their beginning with an 8px inset; first/last changes use natural scroll limits without added padding. Source centering follows the existing navigation preference and preserves source/Live Preview/reading mode. Disabling that preference leaves the source scroll position unchanged, and navigation retains button focus. Passive cursor following, input and refresh do not request centering.

Block headings are native keyboard-accessible buttons: clicking a heading selects its first change, while clicking a change's line-number button selects that specific item. Both share the previous/next centering path, respect source linkage and preserve button focus. Body clicks and text selections do not activate navigation. Stale headings and line-number controls are disabled while a selected snapshot awaits refresh; cached headings use updated line coordinates. The settings label and reading guide describe these navigation controls. Pure additions now place their jump button on the visible current-side line number rather than the empty HEAD column.

The real-host fixture covers heading clicks and keyboard activation, line-number clicks, body double-click selection, nearby changes, pure deletion, first/last changes, repeated clicks, source-link toggling, oversized changes and cross-block copying. Diff/source-editor center errors were at most 0.5px in the regular fixture; reading-mode positions use the host's source-line boundary, with a measured maximum paragraph-center deviation of about 19.1px for the deletion anchor.

Reading-mode checks wait for native preview layout readiness: `setViewState` can resolve before the host computes/restores that layout. Earlier immediate mode-switch runs showed displaced scroll positions and are not counted as passes. Final checks establish navigation after rendering, not a guarantee for navigation concurrent with mode switching. Private renderer fields are inspected only by the test harness; the plugin uses the host navigation API without forced recentering timers or renderer patches.

Popout help is checked with an explicit window `focus` event: CDP foregrounding alone did not activate Obsidian's target window. The test does not overwrite `activeWindow` or modify plugin behavior to force the result. Popout checks run last because closing the CDP window mid-run produced stale host leaves/IPC errors and a timeout; final process cleanup owns both test windows. This verifies help in an activated popout, not native OS window-manager focus or close behavior. Failed/timed-out exploratory runs are not counted as passes.

### Whitespace decoration overflow

Long changed space runs previously used one absolutely positioned pseudo-element containing all their dots. That overlay wrapped independently of the source, allowing columns of dots to extend below their row/block. Preventing overlay wrapping alone merely changed this into horizontal overflow. This was reproduced using the real renderer and stylesheet in standalone Chromium, without an Obsidian theme or formatting plugin.

Spaces now paint dots on their own inline fragments; changed whitespace uses `break-spaces` so long runs wrap within the row. Tabs retain a single, non-wrapping arrow. No source characters are removed, no content is clipped/filtered, and toggling whitespace markers does not change row geometry. Original spaces/tabs remain intact in copied Markdown. This fixes decoration layout, not the previously withdrawn table-formatting classification problem.

```bash
PYTHONIOENCODING=utf-8 python scripts/check-whitespace-layout.py
```

This regression requires Python Playwright with Chromium installed. It bundles the actual renderer with the existing test-only DOM shim, loads the project stylesheet, and checks real pseudo-element/inline-fragment geometry across 280/440/480px widths, 13/18px fonts, Chinese text, tabs and up to 50,000 consecutive spaces. The host smoke test additionally checks generated table padding, exact source copying and the bottom of the final block; screenshots are saved as `whitespace-end.png`.

### Range flags and diff text colors

The editor now uses scheme 2: one `+n`/`~n` flag at the start of a consecutive added/modified range, with a thin gutter rail following its actual wrapped height. Counts refer to current lines; old and new totals are not added together. A red `−n` marks the deletion boundary and counts old lines. There is no full-width deletion rule or plugin tint on source text. The gutter remains 32px and flags stay within 28px; full counts remain in accessible names/tooltips if visually ellipsized.

Rendered tables and native folded blocks do not expose reliable per-source-line geometry. Their flag identifies the first contained change and explicitly labels the number of independent changes in that displayed block; no misleading internal range rail is drawn. Exact ranges and all independent actions remain in the complete right-hand diff. This does not automatically fold, classify or filter anything. Empty-document deletion flags stay within the first row; keyboard focus stays visible inside the fixed gutter.

The right-hand panel uses red old text and green added text, normal theme text for context, and the existing stronger local word backgrounds. Current-row navigation stays blue. Colors adapt to the host theme instead of copying the reference image's solid green background. Disabling changed-word backgrounds preserves colored text; source copying, font preferences and restore safeguards are unchanged.

Range-flag/color evidence: **224 automated tests**, **41 checks per host language**, **36 whitespace-layout cases**, and **0px** source-width/left-edge changes during long-document input/external updates. The color gate composites the actual ancestor/row/word backgrounds and checks text contrast in both default themes at 280/440px, including selected rows. Minimum measured contrast was **4.81:1 light / 4.58:1 dark**. Custom themes remain unverified. The initial neutral-text run failed as expected; an intermediate red color failed the dark changed-word contrast check and was lightened before the final passing runs.

Ignored local evidence:

- `.test-vault/host-mxggm8rn/` — English, 41 checks; `panel-changes-{light,dark}-{280,440}.png` and `flags-{True,False}-{light,dark}.png`.
- `.test-vault/host-wmq8ewte/` — Chinese, 41 checks, same screenshot names.
- `.test-vault/whitespace-2_6eenob/` — 36 layout cases using the actual renderer and stylesheet.
- `.test-vault/stability-9y6_23bc/` — final long-document input/refresh geometry; `.test-vault/stability-6kcok194/` also verifies 1000-line deletion counts with the range-flag implementation.

### Change counts and group labels

Navigation explicitly shows `Change 1 / 3` / `改动 1 / 3`. A group heading now reads, for example, `Current lines 109–116 · 2 changes` / `当前 109–116 行 · 2 处改动`. There is no competing block-number sequence. Counts refer to independent operations, not added/deleted line totals. Groups, context and individual navigation/restoration scopes are unchanged; pure-deletion groups still label HEAD ranges.

Unit coverage checks three changes across two groups, singular/plural English, language switching, shifted cached ranges, pending selection snapshots, and regrouping when context changes without changing the action total. Final **225 automated tests** and **42 checks per host language** pass. Real-host coverage visits each of those three changes and restores only the selected nearby item. The 280/440px light/dark toolbar checks still report no overlap and a 117.5px ordinary header; no CSS/layout adjustment was needed.

Evidence: `.test-vault/host-iptw2fpn/` (English) and `.test-vault/host-eldsowom/` (Chinese), including `change-counts.png`. These use generated notes in fresh profiles, not the user's screenshot content or real vault.

### 0.4.0 community release

The GIF and poster above have now been regenerated with the 0.4.0 build. Evidence is in `.test-vault/demo-kzv9o0yu/`: all six recording checks passed, including exact editor content and unchanged Git HEAD/index. The GIF is 1120 × 848, 184 frames, 23.01 seconds and 506,242 bytes. The Windows recorder explicitly decodes the UTF-8 Git fixture rather than relying on the system GBK locale.

The 0.4.0 candidate also passed `npm run check` (225 tests), fresh English/Chinese host runs (`host-reu7uenr` / `host-fmybq3_m`, 42 checks each), 36 whitespace cases (`whitespace-w3r0ri7v`) and long-document/1,000-line-deletion stability runs (`stability-fmt_9xn4` / `stability-hqelqfer`). One earlier Chinese run (`host-jgkkehk1`) stopped when its renderer execution context was destroyed; that run is retained as failed evidence, not counted as a pass. No product workaround was added for that interruption.

The earlier personal work has been merged into `main`, and the user has authorized the 0.4.0 community release after trying the updated UI. Both READMEs now document flags, colors, change/group counts and navigation. Only the implemented local-HEAD workflow is advertised; the review/storage foundations remain unconnected to the entrypoint and GitLab is not enabled. Validation and recording still use isolated vaults; no real-vault installation is part of this process.

### Repeated-blank paragraph alignment (published 0.4.1; historical)

A generated [paragraph fixture](../tests/fixtures/blank-alignment.json) reproduced the reported `~3`, `~5`, `−6` pattern: the line diff matched the wrong repeated blank lines, so unrelated old/new paragraphs became one action. The complete diff was reversible, but restoring a single item could remove a neighboring edited paragraph or insert its old counterpart elsewhere. This gap was not covered by the 0.4.0 tests.

The fix retains jsdiff's line comparison and all nonblank common anchors. Small ambiguous whitespace-separated ranges use jsdiff character comparison to find exact, complete-line anchors; partial newline matches are not treated as unchanged blank lines. It neither filters whitespace nor merges actions merely to simplify the display. Refinement must preserve at least the original number of unchanged lines; it is bounded to 20,000 characters of component text and the remaining 200ms diff budget, otherwise the ordinary line result is retained. This is not general semantic or moved-paragraph detection.

- `npm run check`: **239 tests** plus lint, type checking, build and local artifact consistency passed. Coverage includes 192 blank-edit/direction combinations, genuine line insertion/deletion, Unicode, trailing whitespace, LF/CRLF, four context settings, 200 repeated-content round-trip fixtures, panel pairing, gutter flags and independent restoration.
- Fresh English/Chinese Obsidian checks: **43 each**, including Source/Live Preview showing only `~3` and `~5`, correct old/new paragraph adjacency, restoration of either group without affecting the other, and native undo. Evidence: `.test-vault/host-onpn0i7v/` and `.test-vault/host-bgo0k7ym/`, with `blank-alignment-source.png` / `blank-alignment-live-preview.png`. Screenshots wait for native notices to disappear; the UI is not altered to hide them.
- Long-document and 1,000-line-deletion stability passed (`stability-y839qhcm` / `stability-8saldtd7`): source width, left edge and gutter width remained unchanged. One earlier auxiliary run (`stability-ivvalwgu`) lost its Markdown leaf before measurement and remains failed evidence; a fresh rerun passed without a product workaround. Whitespace layout: **36 cases** passed (`whitespace-sen15bul`).

Fresh **0.4.1 release-candidate** checks also passed: `npm ci`, `RELEASE_TAG=0.4.1 npm run check`, English/Chinese host runs (`host-1o46acr7` / `host-cumoi4mk`, 43 checks each), long-document / 1,000-line-deletion stability (`stability-vtchprjf` / `stability-09o_7go4`), and 36 whitespace cases (`whitespace-46qjl0dn`). The three installed files in those isolated host/stability vaults match the release-candidate build byte for byte. Production audit remains clear; the three documented moderate development-only findings are unchanged.

The user has authorized committing, pushing and publishing this fix as 0.4.1. The new release follows the official tag-triggered build, attested draft and verification gate; the 0.4.0 tag/assets and real vaults are not modified. Dependencies and the minimum host version remain unchanged. The README recording still accurately identifies its 0.4.0 build; it is not relabeled as a new recording.

### Unreleased native VS Code strategy

The later local migration removes the 0.4.1 custom alignment policy and uses `vscode-diff@3.0.1` for line boundaries and character highlighting. The user explicitly accepted native change ranges rather than paragraph identity. Complete restore previews, freshness checks and native undo remain required. See [the migration evaluation](diff-engine-evaluation.md#current-validation-and-remaining-performance-gate) for 255 passing tests, 45 checks in each host language, and the **still-failing large-deletion/edit performance case**. Neither this source migration nor those new checks are part of the published 0.4.1 release or the 0.4.0 recording.

### Heading flags, continuous rails and flag navigation (unreleased)

Three further user screenshots exposed presentation/navigation issues, reproduced with generated notes in fresh profiles rather than the user's vault:

- A one-line heading still drew a multi-line end cap; its larger rendered height made the short tail visible. Single logical-line additions/modifications now use only a flag.
- Live Preview adds spacing to list gutter rows. Per-row rails stopped at the padded content box, leaving **1.1875px** gaps (and **4px** with larger list spacing). Only continuation rows now fill that padding; first flags retain host positioning, independent changes remain separated, and the fixed 32px gutter/source layout are unchanged.
- A single change spanning a complete rendered table repeated its count at the widget (`~18` appeared twice). A wholly covered widget now continues the existing range. Partially covered or mixed-change widgets retain the conservative labeled block flag, without inventing per-cell boundaries.
- Source flags called the passive row-reveal path. Explicit flag activation now uses the same change-centering path as panel navigation, respecting the existing linkage setting, now labeled **Follow active navigation in the editor**. Passive cursor movement, typing and refresh still avoid forced centering. The native diff engine, its grouping, and restoration scopes are unchanged.

Verification of the final local build:

- **260 tests / 16 files**, lint, types, build and local release consistency pass (`.test-vault/heading-check-final.log`). No version bump or release was performed.
- `scripts/check-heading-navigation.py`: `heading-navigation-g0buqi4k` passes Source/Live Preview, mouse/Enter, linkage on/off, single headings, list-spacing variations, separate ranges, an 18-line change spanning a heading/list/table, passive typing/cursor behavior and native undo. No source content is changed by navigation. Right-side centering error is **0.78125px**; source positioning matches the host's own centered position exactly. Live Preview heading glyphs have the same approximately **5px** midpoint offset as native navigation; no private renderer patch or delayed recentering was added.
- The same final harness against the archived unfixed build fails (`heading-navigation-84to13pc`), including the actual Live Preview `['~18', '~18']` duplication and rail gaps. Earlier failed runs, including an initial mode-readiness wait and an overly strict glyph-midpoint assertion, remain preserved. The final source check compares against the measured native centered position, not a relaxed arbitrary scroll target.
- Full English/Chinese host checks: **45 each**, `host-6_8tytv5` / `host-3a7xeb72`; partial/mixed table and folded-block cases, default light/dark themes, navigation, previews and undo still pass.
- Long-document stability: `stability-gp8c199a`, zero typing/external-write spread for cursor position, source left/width and gutter width. Whitespace layout: `whitespace-tpv411p3`, **36 cases** with the same final stylesheet.
- All three plugin assets in the cited final host/stability vaults match the final local build byte for byte. `main.js`: 307,793 bytes, SHA-256 `c617739eade9ed6baf68bf59e6a80d00efe8a96cdb27883fd1378cba36ff97d1`; `styles.css`: 13,175 bytes, SHA-256 `350f50143d9956e68b7006e8dc65465ecb4afd386703805cbbae568ec3cf49f5`.

These fixes are local only. User screenshots were not copied into the repository; no real vault/profile was read or modified, and no commit/push/release was made. The separate [large-deletion computation-time gate](diff-engine-evaluation.md#current-validation-and-remaining-performance-gate) remains unresolved; these UI checks do not turn that failure into a pass.
