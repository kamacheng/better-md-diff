import { DefaultLinesDiffComputer, type DetailedLineRangeMapping, type RangeMapping } from 'vscode-diff';
import { LocalizedError, t } from './i18n';
import { canonicalizeMarkdownTables, mapCanonicalRangeToRaw, type CanonicalLineMap } from './table-normalize';

import { DEFAULT_SETTINGS, type DocumentLimits } from './options';
export type ChangeKind = 'added' | 'deleted' | 'modified';

export interface DiffRow {
  kind: 'context' | 'added' | 'deleted';
  text: string;
  oldLine: number | null;
  newLine: number | null;
  noNewline: boolean;
  /** Upstream UTF-16 column ranges, zero-based and end-exclusive. */
  inlineChanges?: readonly Readonly<{ from: number; to: number }>[];
  /** Opposite-side line identified by upstream mapping boundaries, for display only. */
  pairedLine?: number;
}

export interface LineChange {
  kind: ChangeKind;
  /** Zero-based, end-exclusive range in the current document; deletions have an empty range. */
  from: number;
  to: number;
  added: number;
  deleted: number;
  /** One contiguous edit, independent of the context used to display hunks. */
  rows: DiffRow[];
}

export interface DiffHunk {
  rows: DiffRow[];
  /** Zero-based navigation target in the current document. */
  line: number;
}

export interface DocumentDiff {
  changes: LineChange[];
  hunks: DiffHunk[];
  added: number;
  deleted: number;
  lineCount: number;
}

export function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

export function assertTextSize(text: string, limits: DocumentLimits = DEFAULT_SETTINGS): void {
  let lines = 1;
  // Count without allocating an array containing every line of a large document.
  for (let i = 0; i < text.length && lines <= limits.maxLines; i++) if (text.charCodeAt(i) === 10) lines++;
  if (new TextEncoder().encode(text).byteLength > limits.maxFileMiB * 1024 * 1024 || lines > limits.maxLines) {
    throw new LocalizedError('文档过大：当前上限为 {size} MiB、{lines} 行，可在插件设置中调整。', { size: limits.maxFileMiB, lines: limits.maxLines });
  }
  if (text.includes('\0')) throw new LocalizedError('该文件包含二进制内容，无法作为 Markdown 比较。');
}

/** Synchronous callers retain a short deadline; only the worker uses a longer budget. */
export function computeDiff(before: string, after: string, contextLines = 3, limits: DocumentLimits = DEFAULT_SETTINGS, maxComputationTimeMs = 200): DocumentDiff {
  assertTextSize(before, limits);
  assertTextSize(after, limits);
  before = normalizeText(before);
  after = normalizeText(after);
  const { parts, mappings, oldMaps, newMaps, oldCompare, newCompare } = computeLineParts(before, after, maxComputationTimeMs, Boolean(limits.ignoreTablePadding));

  const rows: DiffRow[] = [];
  const changes: LineChange[] = [];
  let oldLine = 1;
  let newLine = 1;
  let added = 0;
  let deleted = 0;
  let pending: LineChange | undefined;
  const flush = () => {
    if (!pending) return;
    pending.kind = pending.added && pending.deleted ? 'modified' : pending.added ? 'added' : 'deleted';
    changes.push(pending);
    pending = undefined;
  };

  for (const { kind, lines } of parts) {
    if (kind === 'context') flush();
    else pending ??= { kind: 'added', from: newLine - 1, to: newLine - 1, added: 0, deleted: 0, rows: [] };
    for (const line of lines) {
      const row: DiffRow = {
        kind,
        text: line.endsWith('\n') ? line.slice(0, -1) : line,
        oldLine: kind === 'added' ? null : oldLine++,
        newLine: kind === 'deleted' ? null : newLine++,
        noNewline: !line.endsWith('\n'),
      };
      rows.push(row);
      if (kind !== 'context') pending!.rows.push(row);
      if (kind === 'added') { added++; pending!.added++; pending!.to++; }
      if (kind === 'deleted') { deleted++; pending!.deleted++; }
    }
  }
  flush();
  annotateRows(rows, mappings, oldMaps, newMaps, oldCompare, newCompare);

  const ranges: { from: number; to: number }[] = [];
  rows.forEach((row, index) => {
    if (row.kind === 'context') return;
    const from = Math.max(0, index - contextLines);
    const to = Math.min(rows.length, index + contextLines + 1);
    const last = ranges.at(-1);
    if (last && from <= last.to) last.to = to;
    else ranges.push({ from, to });
  });
  const lineCount = after.split('\n').length;
  const followingLines = new Array<number>(rows.length);
  let following = lineCount - 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i]!.newLine !== null) following = rows[i]!.newLine! - 1;
    followingLines[i] = following;
  }
  const hunks = ranges.map(({ from, to }) => {
    const hunkRows = rows.slice(from, to);
    const firstChanged = hunkRows.findIndex((row) => row.kind !== 'context');
    return { rows: hunkRows, line: followingLines[from + firstChanged]! };
  });
  return { changes, hunks, added, deleted, lineCount };
}

const diffComputer = new DefaultLinesDiffComputer();
interface LinePart { kind: DiffRow['kind']; lines: string[] }

interface LinePartsResult {
  parts: LinePart[];
  mappings: readonly DetailedLineRangeMapping[];
  oldMaps?: (CanonicalLineMap | undefined)[];
  newMaps?: (CanonicalLineMap | undefined)[];
  oldCompare: readonly string[];
  newCompare: readonly string[];
}

/** Adapt VS Code's one-based editor ranges to physical lines, retaining each LF. */
function computeLineParts(before: string, after: string, maxComputationTimeMs: number, ignoreTablePadding: boolean): LinePartsResult {
  const beforeRaw = before.split('\n');
  const afterRaw = after.split('\n');
  const oldCanonical = ignoreTablePadding ? canonicalizeMarkdownTables(beforeRaw) : undefined;
  const newCanonical = ignoreTablePadding ? canonicalizeMarkdownTables(afterRaw) : undefined;
  const oldCompare = oldCanonical ? oldCanonical.lines : beforeRaw;
  const newCompare = newCanonical ? newCanonical.lines : afterRaw;
  const diff = diffComputer.computeDiff(oldCompare, newCompare, {
    ignoreTrimWhitespace: false, computeMoves: false, maxComputationTimeMs,
  });
  // The library can return a coarser result on timeout. Never expose it as a
  // precise restoration scope, and do not fall back to another alignment policy.
  if (diff.hitTimeout) throw new LocalizedError('差异计算超时，请缩小文档或变更范围后重试。');
  const oldLines = before.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const newLines = after.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const parts: LinePart[] = [];
  let oldFrom = 0, newFrom = 0, oldCursor = 0, newCursor = 0;
  const editsUntil = (oldTo: number, newTo: number) => {
    if (oldTo > oldFrom) parts.push({ kind: 'deleted', lines: oldLines.slice(oldFrom, oldTo) });
    if (newTo > newFrom) parts.push({ kind: 'added', lines: newLines.slice(newFrom, newTo) });
  };
  const commonUntil = (oldTo: number, newTo: number) => {
    for (; oldCursor < oldTo && newCursor < newTo; oldCursor++, newCursor++) {
      // Only compare the line pairs supplied by the engine. The editor's final
      // empty line is not a physical line; an EOF newline change must remain an edit.
      const exact = oldLines[oldCursor] === newLines[newCursor];
      const sameTable = ignoreTablePadding && !exact
        && oldCompare[oldCursor] === newCompare[newCursor]
        && oldLines[oldCursor]!.endsWith('\n') === newLines[newCursor]!.endsWith('\n');
      if (!exact && !sameTable) continue;
      editsUntil(oldCursor, newCursor);
      parts.push({ kind: 'context', lines: [sameTable ? newLines[newCursor]! : oldLines[oldCursor]!] });
      oldFrom = oldCursor + 1;
      newFrom = newCursor + 1;
    }
  };
  for (const change of diff.changes) {
    commonUntil(Math.min(change.original.startLineNumber - 1, oldLines.length), Math.min(change.modified.startLineNumber - 1, newLines.length));
    oldCursor = Math.min(change.original.endLineNumberExclusive - 1, oldLines.length);
    newCursor = Math.min(change.modified.endLineNumberExclusive - 1, newLines.length);
  }
  commonUntil(oldLines.length, newLines.length);
  editsUntil(oldLines.length, newLines.length);
  return { parts, mappings: diff.changes, oldMaps: oldCanonical?.maps, newMaps: newCanonical?.maps, oldCompare, newCompare };
}

/** Project upstream character mappings; never run another matcher in the view. */
function annotateRows(
  rows: DiffRow[],
  mappings: readonly DetailedLineRangeMapping[],
  oldMaps?: (CanonicalLineMap | undefined)[],
  newMaps?: (CanonicalLineMap | undefined)[],
  oldCompare?: readonly string[],
  newCompare?: readonly string[],
): void {
  const oldRows = new Map<number, DiffRow>(), newRows = new Map<number, DiffRow>();
  const spans = new Map<DiffRow, { from: number; to: number }[]>();
  const pairs = new Map<DiffRow, DiffRow | null>();
  for (const row of rows) {
    if (row.kind === 'context') continue;
    if (row.oldLine !== null) oldRows.set(row.oldLine, row);
    if (row.newLine !== null) newRows.set(row.newLine, row);
    spans.set(row, []);
  }
  const mark = (range: RangeMapping['originalRange'], side: Map<number, DiffRow>, maps?: (CanonicalLineMap | undefined)[], compare?: readonly string[]) => {
    for (let line = range.startLineNumber; line <= range.endLineNumber; line++) {
      const row = side.get(line);
      if (!row) continue;
      const lineLength = compare?.[line - 1]?.length ?? row.text.length;
      const from = line === range.startLineNumber ? range.startColumn - 1 : 0;
      const to = line === range.endLineNumber ? range.endColumn - 1 : lineLength;
      if (from >= to) continue;
      const map = maps?.[line - 1];
      const mapped = map ? mapCanonicalRangeToRaw(map, from, to) : { from, to };
      if (mapped && mapped.from < mapped.to) spans.get(row)!.push(mapped);
    }
  };
  const pair = (oldLine: number, newLine: number) => {
    const old = oldRows.get(oldLine), added = newRows.get(newLine);
    if (!old || !added) return;
    // Ambiguous many-to-one mappings stay unpaired rather than inventing a match.
    for (const [row, other] of [[old, added], [added, old]] as const) {
      pairs.set(row, pairs.has(row) && pairs.get(row) !== other ? null : other);
    }
  };
  for (const mapping of mappings) {
    for (const { originalRange: old, modifiedRange: added } of mapping.innerChanges!) {
      mark(old, oldRows, oldMaps, oldCompare);
      mark(added, newRows, newMaps, newCompare);
      if ((old.startLineNumber === old.endLineNumber && added.startLineNumber === added.endLineNumber)
        || (old.startColumn > 1 && added.startColumn > 1)) pair(old.startLineNumber, added.startLineNumber);
      // A common suffix can identify a row after an inserted/deleted line.
      if (old.endColumn <= (oldCompare?.[old.endLineNumber - 1]?.length ?? oldRows.get(old.endLineNumber)?.text.length ?? 0)
        && added.endColumn <= (newCompare?.[added.endLineNumber - 1]?.length ?? newRows.get(added.endLineNumber)?.text.length ?? 0)) pair(old.endLineNumber, added.endLineNumber);
    }
  }
  for (const [row, ranges] of spans) row.inlineChanges = Object.freeze(ranges.map(range => Object.freeze(range)));
  for (const [row, other] of pairs) {
    if (other && pairs.get(other) === row) row.pairedLine = (row.kind === 'deleted' ? other.newLine : other.oldLine)!;
  }
}

/** Pure deletions anchor to the following line, or the last line at EOF. */
export function changeAnchor(change: LineChange, lineCount: number): number {
  return Math.min(change.from, Math.max(0, lineCount - 1));
}

/** Human-readable operation scope, not the first line of a context group. */
export function changeRange(change: LineChange): string {
  if (change.kind === 'deleted') {
    const from = change.rows[0]!.oldLine!;
    const to = change.rows[change.rows.length - 1]!.oldLine!;
    return from === to ? t('恢复 HEAD 第 {from} 行', { from }) : t('恢复 HEAD 第 {from}–{to} 行', { from, to });
  }
  const from = change.from + 1, to = change.to;
  return from === to ? t('当前第 {from} 行', { from }) : t('当前第 {from}–{to} 行', { from, to });
}
