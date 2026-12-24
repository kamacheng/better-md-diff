import type { DiffHunk, DiffRow } from './diff';
import { t } from './i18n';

export interface InlineSegment {
  text: string;
  changed: boolean;
}

export interface InlineHighlights {
  segments: Map<DiffRow, InlineSegment[]>;
  pairs: Map<DiffRow, DiffRow>;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Project already-computed mappings without matching across hidden context. */
export function highlightHunks(hunks: readonly DiffHunk[]): InlineHighlights {
  const result: InlineHighlights = { segments: new Map(), pairs: new Map() };
  for (const hunk of hunks) {
    const highlights = highlightRows(hunk.rows);
    for (const [row, segments] of highlights.segments) result.segments.set(row, segments);
    for (const [row, pair] of highlights.pairs) result.pairs.set(row, pair);
  }
  return result;
}

export function highlightRows(rows: readonly DiffRow[]): InlineHighlights {
  const result: InlineHighlights = { segments: new Map(), pairs: new Map() };
  const oldRows = new Map(rows.filter(row => row.kind === 'deleted').map(row => [row.oldLine, row]));
  const newRows = new Map(rows.filter(row => row.kind === 'added').map(row => [row.newLine, row]));
  for (const row of rows) {
    result.segments.set(row, segmentsFor(row));
    if (row.pairedLine === undefined) continue;
    const pair = (row.kind === 'deleted' ? newRows : oldRows).get(row.pairedLine);
    if (pair) result.pairs.set(row, pair);
  }
  return result;
}

/** Expand paint boundaries only: DOM spans must not split surrogate pairs or graphemes. */
function segmentsFor(row: DiffRow): InlineSegment[] {
  if (row.kind === 'context' || row.inlineChanges?.length === 0) return [{ text: row.text, changed: false }];
  if (!row.inlineChanges || (row.inlineChanges.length === 1 && row.inlineChanges[0]!.from === 0 && row.inlineChanges[0]!.to === row.text.length)) {
    return [{ text: row.text, changed: true }];
  }
  const characters = graphemes.segment(row.text);
  const ranges: { from: number; to: number }[] = [];
  for (const range of row.inlineChanges) {
    const first = characters.containing(range.from), last = characters.containing(range.to - 1);
    const from = first?.index ?? range.from, to = last ? last.index + last.segment.length : range.to;
    const previous = ranges.at(-1);
    if (previous && from <= previous.to) previous.to = Math.max(previous.to, to);
    else ranges.push({ from, to });
  }
  const result: InlineSegment[] = [];
  let from = 0;
  for (const range of ranges) {
    if (range.from > from) result.push({ text: row.text.slice(from, range.from), changed: false });
    result.push({ text: row.text.slice(range.from, range.to), changed: true });
    from = range.to;
  }
  if (from < row.text.length) result.push({ text: row.text.slice(from), changed: false });
  return result;
}

/** Display projection only: preserve the canonical diff rows for navigation and restoration. */
export function pairDiffRows(rows: readonly DiffRow[], pairs: ReadonlyMap<DiffRow, DiffRow>): DiffRow[] {
  const result: DiffRow[] = [];
  for (let start = 0; start < rows.length;) {
    if (rows[start]!.kind === 'context') { result.push(rows[start++]!); continue; }
    let end = start;
    while (end < rows.length && rows[end]!.kind !== 'context') end++;
    const block = rows.slice(start, end);
    const added = block.filter((row) => row.kind === 'added');
    const positions = new Map(added.map((row, index) => [row, index]));
    let nextAdded = 0;
    for (const old of block.filter((row) => row.kind === 'deleted')) {
      const pair = pairs.get(old);
      const index = pair && positions.get(pair);
      if (index !== undefined) {
        while (nextAdded < index) result.push(added[nextAdded++]!);
        result.push(old, added[nextAdded++]!);
      } else result.push(old);
    }
    result.push(...added.slice(nextAdded));
    start = end;
  }
  return result;
}

/** Only CSS decorations visualize whitespace, so copying still yields actual spaces/tabs. */
export function renderHighlightedText(container: HTMLElement, row: DiffRow, segments: readonly InlineSegment[]): void {
  container.replaceChildren();
  container.toggleAttribute('data-source-empty', !row.text);
  const document = container.ownerDocument;
  for (const segment of segments) {
    if (!segment.changed || row.kind === 'context') {
      container.append(document.createTextNode(segment.text));
      continue;
    }
    const mark = container.createEl('mark');
    mark.className = `bmd-inline-change bmd-inline-${row.kind}`;
    for (const piece of segment.text.match(/ +|\t|[^ \t]+/g) ?? []) {
      if (piece.startsWith(' ') || piece === '\t') {
        const whitespace = mark.createSpan();
        whitespace.className = 'bmd-inline-whitespace';
        whitespace.textContent = piece;
        whitespace.dataset.symbol = piece === '\t' ? '→' : '·'.repeat(piece.length);
      } else mark.append(document.createTextNode(piece));
    }
  }
  if (!row.text) {
    container.append(document.createTextNode(' '));
    if (row.kind !== 'context') {
      container.classList.add('bmd-empty-line');
    }
  }
  localizeHighlightedText(container, row);
}

/** Update only UI metadata; source text nodes and copy selections are never replaced. */
export function localizeHighlightedText(container: HTMLElement, row: DiffRow): void {
  const added = row.kind === 'added';
  container.querySelectorAll<HTMLElement>('mark').forEach((mark) => { mark.title = t(added ? '新增内容' : '删除内容'); });
  container.querySelectorAll<HTMLElement>('.bmd-inline-whitespace').forEach((whitespace) => {
    whitespace.title = t(whitespace.textContent === '\t' ? (added ? '新增制表符' : '删除制表符') : (added ? '新增空格' : '删除空格'));
  });
  if (!row.text && row.kind !== 'context') { container.title = t(added ? '新增空行' : '删除空行'); container.dataset.emptyLabel = t('空行'); }
  const newline = container.querySelector('.bmd-no-newline');
  if (newline) newline.textContent = t(' ⏎ 无末尾换行');
}
