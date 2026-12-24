# Diff engine evaluation

Status: the user explicitly approved **fully adopting VS Code's matching and change-boundary strategy** after reviewing the counterexample below. The local migration uses only `vscode-diff@3.0.1` for both line and character comparison, with no paragraph-identity guarantee or custom realignment. Unit/build checks and English/Chinese host checks pass; **the large-deletion performance gate remains unresolved**. No real vault installation, commit, push or release was made. Version metadata is still 0.4.1, but these local builds are not the published 0.4.1 assets. The initial seven-case investigation and failed old-contract assertions below are retained as historical evidence.

## What the supplied screenshots establish

The two screenshots have identical pixels throughout the right-hand diff panel (rectangle `(1414, 70)` to `(1920, 1000)`, exclusive upper bounds). Both show the same HEAD, `+12 / -15`, and change `2 / 9`. They therefore do not capture a change in the displayed diff. The heading on the left switches between showing and hiding Markdown markers, consistent with Live Preview's editing state; this alone does not identify a diff-engine failure.

The panel compares HEAD with the current buffer, not the buffer immediately before the last keystroke. Existing paragraph rewrites remain in that comparison. This does not rule out an intermediate regrouping, stale display, or another buffer update that the screenshots did not capture.

An exact reproduction of the reported transition still requires three texts: the HEAD baseline, the buffer immediately before the space, and the buffer immediately after it. A redacted minimal section must preserve its blank lines and whitespace. No real vault was read or changed during this investigation, and the supplied screenshots were not copied into the repository.

## Published 0.4.1 implementation (historical)

The published 0.4.1 engine is jsdiff's Myers-based `diffLines`, followed by the custom `alignBlankLines` / `refineBlankBlock` policy added in 0.4.1. The policy also calls jsdiff's `diffChars`; it is not a handwritten Myers implementation. Nevertheless, its anchor rules and bounded fallback are our own maintenance responsibility.

Passing the previous regression establishes that case, not general paragraph-alignment stability. Prefer a maintained editor-oriented engine to further custom alignment policies.

## Candidates and primary sources

### Git native diff

[Git's documentation](https://git-scm.com/docs/git-diff) specifies `myers`, `minimal`, `patience`, and `histogram`; the indent heuristic is enabled by default. Histogram extends patience to low-occurrence common elements. `--no-index` compares filesystem paths and reports differences with exit code 1.

This is a mature implementation, but its output is not automatically suitable for our independently restorable changes. Our previous blank-line fixture still exposes undesirable boundaries (see results below). A straightforward `--no-index` integration would also need temporary snapshots to compare an unsaved buffer; no such integration or note-file writing was implemented.

### VS Code advanced diff through `vscode-diff`

The [third-party package's README](https://github.com/micnil/vscode-diff#readme) identifies `DefaultLinesDiffComputer` as the extracted VS Code implementation, documents the line and inner character mappings, and explicitly states that the maintainer is not affiliated with Microsoft. Its contribution policy rejects algorithm changes that diverge from upstream.

[Microsoft's upstream implementation](https://github.com/microsoft/vscode/blob/main/src/vs/editor/common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.ts) performs line alignment, character refinement, and boundary optimization; it considers line whitespace changes when `ignoreTrimWhitespace` is false. The code is MIT-licensed. This is an editor-oriented comparison engine, not just an unprocessed line-level shortest edit script.

Tested package: **`vscode-diff@3.0.1`**, zero declared runtime dependencies. This is a candidate for adoption, not a claim that its maintenance, every upstream change, or all of our integration requirements have already been audited. Pin the chosen release and preserve attribution if adopting it.

### Microsoft `@vscode/diff`

The [VS Code manifest](https://github.com/microsoft/vscode/blob/main/package.json) observed during this evaluation pins `@vscode/diff` to `0.0.2-7`. That package was tested separately using its public `createDiffComputer()` API and default TypeScript backend.

Its distributed README begins:

> Experimental — this package is in early development. The API may change without notice and bugs are expected. Do not depend on it for production workloads yet.

The [npm metadata](https://registry.npmjs.org/@vscode%2fdiff) reported `latest` as `0.0.2-0`, with a separate `next` prerelease series. The repository named by the package (`microsoft/vscode-packages`) returned HTTP 404 during this check. We therefore inspected the distributed README and declarations, rather than claiming to have audited that repository.

Do not equate an official namespace with a production-stability guarantee. The tested experimental package is not the recommended production dependency.

## Local comparison

All inputs were synthetic. During the initial investigation, candidate packages were installed only under ignored `.test-vault/debug/engine-comparison/`, with installation scripts disabled. The subsequent user-approved migration added only the pinned `vscode-diff@3.0.1` package to the root dependencies; the experimental package remains isolated.

Versions: Git `2.42.0.windows.2`, jsdiff 9.0.0 from the published 0.4.1 lockfile, `vscode-diff@3.0.1`, and `@vscode/diff@0.0.2-7`. VS Code options:

```js
{
  ignoreTrimWhitespace: false,
  computeMoves: false,
  maxComputationTimeMs: 200
}
```

Git used `--no-index --no-color --no-ext-diff --no-textconv --text --no-renames --indent-heuristic --inter-hunk-context=0 --unified=0`, an explicit algorithm, and `core.autocrlf=false`. These commands compared only synthetic files and did not stage or write Git objects.

### Previous blank-line regression

Input: committed `tests/fixtures/blank-alignment.json`. Ranges below are one-based and inclusive.

| Engine | Result |
| --- | --- |
| Plain jsdiff | The previously reproduced wrong pairing: `+3/-1`, `+5/-1`, followed by `-6`. |
| Current 0.4.1 policy | Expected two changes: lines 3–5 (`+3/-3`), lines 7–11 (`+5/-5`). |
| Git Myers / minimal / patience | One replacement covering lines 3–11 (`+9/-9`), including the unchanged separating blank line. Not an equivalent replacement for our two independent actions. |
| Git histogram | First change pairs old line 3 with new lines 3–5; second pairs old lines 5–11 with new lines 7–11. Paragraph boundaries still do not match the expected actions. |
| `vscode-diff` advanced | Directly returns the expected two changes, lines 3–5 and 7–11, plus precise inner character mappings. No custom blank-line correction applied. |
| Experimental `@vscode/diff` | Returns the actual inserted characters; applying the edits reconstructs the target. Not selected for production due to the package warning. |

### Other probes

Seven cases were run in total:

1. A heading is the only changed line, with one extra space after `3.4`.
2. Two paragraphs are already rewritten, with the heading unchanged.
3. The same paragraph rewrites plus the extra heading space.
4. The previous blank-line regression above.
5. A Chinese heading with emoji and one inserted space.
6. Adding the final newline to a file.
7. Deleting a real paragraph.

The current production engine handles the simple single-space control as exactly one modified line. In the synthetic pre-existing-rewrites case, its other two change objects remain identical after the heading edit. This control does **not** reproduce or disprove the user's unrecorded transition.

For the VS Code candidate, all seven cases returned without timeout. Applying its inner mappings reconstructed both complete texts in both directions. The experimental package's public edits reconstructed the target in all seven cases. These are comparison probes, not a replacement for the project's full regression suite or host testing.

Local diagnostic command and evidence (ignored, not release assets):

```sh
node .test-vault/debug/engine-comparison/compare.mjs
```

- `.test-vault/debug/engine-comparison/compare.log`
- `.test-vault/debug/engine-comparison/results.json`
- `.test-vault/debug/engine-comparison/*-{myers,minimal,patience,histogram}.patch`

## Recommendation and adoption gate

The initial recommendation was to evaluate **VS Code's advanced engine through the pinned `vscode-diff` package**, rather than adding more `alignBlankLines` special cases or blindly switching to Git histogram. The user initially approved attempting this migration. Broader regressions exposed the boundary tradeoff below; after seeing its exact restoration results, the user accepted native boundaries rather than retaining semantic paragraph pairing.

For an approved migration:

1. Verify the package's upstream correspondence and licensing, then replace the custom alignment policy. Keep adaptation limited to coordinates/data structures; do not silently add another matching algorithm.
2. Preserve exact whitespace, current-buffer comparisons, independent restoration, freshness checks, and native undo. Do not reduce counts by filtering or hide differences through larger restoration ranges.
3. Test EOF carefully: the candidate's line arrays include a trailing empty editor line. For `Example` → `Example\n`, its coarse line range looks like an insertion at line 2, while the inner mapping precisely adds the newline. Raw line ranges cannot simply be passed to the existing restoration code without validating their semantics.
4. Run the entire diff, copy, panel, editor, and restoration suites, plus isolated host tests and performance limits. Include the user's exact three-text reproduction when available. Handle reported timeouts conservatively rather than presenting an approximate/coarse result as a verified precise restoration scope.
5. Do not claim that any mature engine provides semantic paragraph identity or eliminates every ambiguous match. The migration authorization does not include a real-vault installation, commit, push, or release.

## Historical gate: upstream behavior conflicted with the previous requirements

The first integration run (`tests/diff.test.ts`, `tests/revert.test.ts`, `tests/panel.test.ts`, `tests/editor.test.ts`) passed 100 tests and failed 2. The failing assertions were retained:

- With an additional real deleted paragraph, the upstream engine joins that deletion to the preceding replacement instead of returning the previously independent third action.
- In the existing 192-case blank-line/edit-direction matrix, some corresponding old/new paragraphs belong to different changes. This is not merely a count difference: an old Beta paragraph can be paired with the new Gamma paragraph.

A direct call to the library's public API, **without our adapter**, reproduces the second issue in **14/192 cases for advanced** and **86/192 cases for legacy**. The first failing combination prefixes each paragraph with `1` and changes only the first intervening blank line to `1`. Original line 5 (Beta) is paired to modified line 7 (Gamma), and original line 7 to modified line 9. This violated the then-required same-paragraph operation-scope regression, despite the output still being a valid full-text transformation. The later explicit user decision changed that contract; it did not change the upstream behavior.

The new large-region regression did move from red to green: the previous custom policy fell back at its 20,000-character cap, while the VS Code candidate keeps the expected two actions for that fixture. This improvement does not cancel the other regressions.

Evidence:

```sh
node .test-vault/debug/engine-comparison/engine-regression-count.mjs
npx vitest run tests/diff.test.ts tests/revert.test.ts tests/panel.test.ts tests/editor.test.ts
```

- `.test-vault/debug/engine-comparison/migration-red.log` — old implementation fails the added large-region test.
- `.test-vault/debug/engine-comparison/migration-first.log` — 100 passed, 2 failed after integration.
- `.test-vault/debug/engine-comparison/engine-regression-count.json` — direct upstream results and the first synthetic counterexample for each algorithm.
- `.test-vault/debug/engine-comparison/migration-probe.log` — full upstream line and inner mappings.

### Three-paragraph counterexample requested by the user

The failure was reduced to synthetic three-paragraph inputs (both end with LF):

| Line | Before | Current |
| --- | --- | --- |
| 1 | `Alpha` | `1Alpha` |
| 2 | empty | `1` |
| 3 | `Beta` | `1Beta` |
| 4 | empty | empty |
| 5 | `Gamma` | `1Gamma` |

Direct `DefaultLinesDiffComputer` output, one-based inclusive ranges:

- Old line 1 → current lines 1–3 (`-1/+3`).
- Old lines 3–5 → current line 5 (`-3/+1`).

Thus the matched empty line is old line 2 → current line 4, rather than old line 4 → current line 4. Expected same-paragraph actions would instead pair old/current lines 1–3 and then old/current line 5.

The in-progress adapter returns the same scopes. Actual `prepareTextRevert` calls on these synthetic inputs confirm:

- Restoring only item 1 gives `Alpha\n\n1Gamma\n`, removing the current Beta paragraph.
- Restoring only item 2 gives `1Alpha\n1\n1Beta\n\nBeta\n\nGamma\n`, retaining the edited Beta and inserting an additional old Beta.

This is not a reproduction of the user's unseen original buffer transition; it demonstrates the upstream boundary tradeoff without private note content. Evidence: `.test-vault/debug/engine-comparison/minimal-vscode-counterexample.ts` and `.json`. The synthetic assertions deliberately capture the candidate's problematic behavior for diagnosis; they are not acceptance tests.

## Accepted contract and local implementation

The user's subsequent decision was: “那就完全采用 vscode 的策略吧。” The contract is now **restore the selected diff range to its displayed HEAD content**, not undo one logical paragraph or editing gesture. Native matching can split or combine paragraphs; changing nearby text can change boundaries.

- `DefaultLinesDiffComputer` supplies line ranges and inner UTF-16 character mappings from one computation. `ignoreTrimWhitespace: false`, `computeMoves: false`, and the existing 200ms computation limit remain explicit.
- The custom blank-line alignment and jsdiff-based character/row-similarity matching are removed. `vscode-diff@3.0.1` is the only runtime dependency; jsdiff is no longer used for highlighting either.
- The adapter retains exact physical lines, LF/CRLF/EOF handling and full-text restoration. Display pairing uses only unambiguous upstream mapping boundaries; it does not independently compare row similarity. Painting may extend a highlight to whole grapheme clusters without changing stored mappings or operation scopes.
- Panel cache signatures include character ranges and relative display pairs. Text-identical cards cannot reuse incompatible mapping metadata.
- Confirmation shows the entire current and HEAD content of the selected range, with scrolling rather than truncation. Raw text stays literal, newline metadata is separate, and previews are keyboard reachable. Cancel, HEAD/current freshness checks, and one native undoable edit remain intact.
- Both the third-party extraction's MIT license and Microsoft's MIT copyright/license are embedded in the build. This does not make the package a Microsoft-published dependency or imply parity with every VS Code release.

The previous semantic assertions were explicitly replaced with native-boundary assertions, not quietly deleted to hide failures. The 192-case matrix compares against the upstream public API. `tests/fixtures/native-boundaries.json` retains the five-line counterexample: both its surprising per-item restoration results and complete restoration back to the original are asserted, including context settings 0, 3 and 10.

## Current validation and remaining performance gate

Passed on the initial migration build, before the subsequent [heading/gutter/navigation fixes](demo.md#heading-flags-continuous-rails-and-flag-navigation-unreleased). The later section records the new 260-test build and its separate host evidence; the earlier assets/timings below remain historical evidence:

- npm 10 clean `npm ci`, followed by `npm run check`: **16 files / 255 tests**, lint, type checking, production build and local release-asset consistency. This is not release authorization. Tests include 400 generated restoration/projection cases, 120 generated display projections, real whitespace, Unicode/graphemes, EOF, a heading-only space edit, timeout rejection and complete previews.
- English/Chinese isolated Obsidian: **45 checks each**, in `host-xwbzu4ot` and `host-3gux41vj`. Source/Live Preview disclose the counterexample's full ranges; cancel, both actual per-item restorations and native undo pass. A synthetic heading-space keystroke leaves the two pre-existing change ranges unchanged. The unseen original user-buffer transition is still not reproduced.
- Long-document layout: `stability-koute8g5`; typing and external writes preserve cursor position and have zero spread in content left/width and gutter width. Active navigation also preserves horizontal geometry.
- Whitespace layout: `whitespace-oh06qo74`, **36 cases**, including long whitespace and Unicode display.
- Production audit: **0 known vulnerabilities**. Full audit still reports the three previously disclosed moderate development-chain findings (`moment`, `obsidian`, `eslint-plugin-obsidianmd`); they were not cleared by a downgrade or hidden.
- `main.js`: **306,611 bytes**, versus 128,945 in published 0.4.1. SHA-256: `09ef7995f60e0376e96bbf5fbec721cc5beb3eaedb9656b64fa944f834c82639`. The three files installed in those fresh host/stability vaults match the local build byte for byte. No real vault/profile was inspected or modified.

**Not passed: 1,000-line deletion followed by a one-character edit on the adjacent retained line.** The unedited deletion displays `−1000` correctly in a 28px flag. After typing, upstream character refinement exceeds 200ms, so the plugin correctly refuses the coarse result but cannot show the requested diff. This is a user-visible performance regression, not a completed stability check.

Direct upstream measurements on the same synthetic text: a 200ms budget reports `hitTimeout`; 1,000ms and 5,000ms probe budgets finish in approximately **480–485ms** on this machine. These larger budgets were used only in the diagnostic script, not in the plugin. Increasing a synchronous main-thread budget to make the test pass would increase input stalls; no such change or alternative matching fallback was introduced.

The final host diagnostic (`stability-53xk5pd7`) confirms the actual error message, preserves the typed character, and shows **zero stale flags and zero enabled restore buttons**. The harness now records terminal errors while its browser is still alive and fails explicitly; it does not treat an error as a successful ready state. The earlier failed runs (`stability-_c54hxkv`, `stability-cs4p5s9d`) are retained, including the intermediate diagnostic attempt that ran after Playwright had closed.

Evidence under ignored `.test-vault/`:

- `debug/engine-comparison/native-check-clean.log`, `native-production-audit.json`, `native-full-audit.json`.
- `debug/engine-comparison/large-deletion-cost.json` contains only synthetic input and direct upstream timings.
- `vscode-native-host-en.log`, `vscode-native-host-zh.log`, `vscode-native-stability.log`, `vscode-native-whitespace.log`.
- `vscode-native-deletion.log`, `vscode-native-deletion-diagnostic.log`, `vscode-native-deletion-final-diagnostic.log` and their isolated case directories.

The migration is not a fully accepted installation/release candidate while this performance gate remains unresolved. A next step is to evaluate moving comparison off the UI thread before allowing a longer native computation window; that architecture change has not been implemented. No algorithm fork, timeout-result restoration, version bump, real-vault installation, commit, push or release is included in this work.
