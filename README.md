# Better MD Diff

> **Archived:** This repository has been archived and is no longer actively maintained.

[简体中文](README.zh-CN.md)

Compare Markdown with **Git HEAD (the latest commit)** in Obsidian, highlight changed text, and restore individual changes after confirmation.

![Obsidian demo: edit, inspect a deletion, restore one change, and undo](docs/images/obsidian-demo.gif)

Recorded with Better MD Diff 0.4.0 in desktop Obsidian using a public-domain excerpt from *Pride and Prejudice* with demonstration edits. [Demo details](docs/demo.md) · [0.4.1 release notes](docs/releases/0.4.1.md).

**Unreleased source migration:** comparison now uses `vscode-diff@3.0.1`, a third-party extraction of VS Code's advanced diff engine. Both change ranges and word highlights follow that engine; there is no custom paragraph alignment. The public **0.4.1** release does not include this migration.

Validation is not complete: deleting many lines and editing an adjacent line can hit the computation limit. See the [migration results and remaining gate](docs/diff-engine-evaluation.md#current-validation-and-remaining-performance-gate).

## Installation

Requires desktop **Obsidian 1.8.0+** and a local **Git** installation.

Open **Settings → Community plugins → Browse**, search for **Better MD Diff**, install it, and enable it. If already installed, check for updates under **Community plugins** and update Better MD Diff.

## Usage

1. Edit a Git-tracked Markdown note in Source mode or Live Preview.
2. Click an editor flag or the **Git diff** ribbon icon to review changes. In the panel, **red text is old content, green text is added content**; stronger local backgrounds highlight changed words.
3. Use **↑ / ↓** to visit individual changes. Click a group heading to select its first change, or a change's line-number button to select that item. Source navigation follows your settings.
4. Click a restore arrow and check the complete current/HEAD preview. Restoration replaces exactly that displayed range, which may not correspond to one paragraph. Press **Ctrl/Cmd+Z** in the source editor to undo.

### Editor flags

| Flag | Meaning |
| --- | --- |
| Green `+n` | `n` added lines in the current note |
| Blue `~n` | `n` modified lines in the current note |
| Red `−n` | `n` deleted old lines, marked at their boundary—not as a deleted following line |

Single-line additions/modifications show only a flag. Multi-line ranges have one starting flag and a continuous gutter rail, including fully covered rendered tables or folded blocks. Partial or mixed blocks retain a labeled block flag; use the panel for exact ranges. Source text stays untinted, and the fixed-width gutter avoids horizontal shifts during refreshes. Large counts keep their full value in tooltips. Flags appear in Source mode and Live Preview, not Reading view.

Clicking a flag or panel navigation control centers the selected change. **Follow active navigation in the editor** also centers the source, using the host's native positioning. Typing and ordinary cursor movement only reveal the corresponding diff rows when needed; they do not force either side back to the center.

### Changes versus reading groups

**Change 1 / 3** counts computed change items, not the number of boxes or editing gestures. Nearby items share context: two groups may contain **2 changes** and **1 change**. Their headings show the line range and contained change count. VS Code's boundaries can split or combine paragraphs; reading-group context never enlarges an item's restoration scope.

Text remains selectable and copies as original Markdown, without controls or line numbers. Settings retain font size, changed-word/whitespace markers, and source-following options; the **?** button explains the display.

The plugin never stages, commits, or pushes. Restoration checks the current note and Git baseline before applying one undoable edit. Back up important notes first.

## Scope

This release compares against **local Git HEAD**. Accepted-baseline review and GitLab comparison are not yet available.

## License

[MIT](LICENSE). `vscode-diff` and its extracted Microsoft VS Code code are MIT-licensed; both copyright notices and full licenses are included in the build. Microsoft attribution is also retained in [licenses/vscode.txt](licenses/vscode.txt).
