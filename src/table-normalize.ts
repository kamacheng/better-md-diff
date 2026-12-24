const DELIMITER_CELL = /^(:?)(-{1,})(:?)$/;
const FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*$|(~{3,}).*$)/;

export interface CanonicalLineMap {
  canonical: string;
  rawLength: number;
  /** Raw UTF-16 start index for each character in `canonical`. */
  charStart: readonly number[];
  /** Raw UTF-16 end-exclusive index for each character in `canonical`. */
  charEnd: readonly number[];
}

interface RawCellSpan {
  start: number;
  end: number;
  trimmed: string;
  trimmedStart: number;
  trimmedEnd: number;
}

interface ParsedRawTableLine {
  prefix: string;
  pipePositions: number[];
  hasLeadingPipe: boolean;
  hasTrailingPipe: boolean;
  cells: RawCellSpan[];
  isDelimiter: boolean;
}

function parseRawTableLine(line: string): ParsedRawTableLine | null {
  const prefixMatch = /^([ \t]*(?:>[ \t]*)*)/.exec(line);
  const prefix = prefixMatch ? prefixMatch[1]! : '';
  const bodyStart = prefix.length;
  const trimmedBody = line.slice(bodyStart).trimEnd();
  if (!trimmedBody || !trimmedBody.includes('|')) return null;

  const pipePositions: number[] = [];
  for (let i = 0; i < trimmedBody.length; i++) {
    if (trimmedBody.charCodeAt(i) !== 124 /* | */) continue;
    let slashes = 0;
    for (let j = i - 1; j >= 0 && trimmedBody.charCodeAt(j) === 92 /* \ */; j--) slashes++;
    if (slashes % 2 === 0) pipePositions.push(bodyStart + i);
  }
  if (!pipePositions.length) return null;

  const hasLeadingPipe = pipePositions[0] === bodyStart;
  const hasTrailingPipe = pipePositions[pipePositions.length - 1] === bodyStart + trimmedBody.length - 1;

  const segStarts: number[] = [bodyStart];
  const segEnds: number[] = [];
  for (const pos of pipePositions) {
    segEnds.push(pos);
    segStarts.push(pos + 1);
  }
  segEnds.push(bodyStart + trimmedBody.length);

  const firstCell = hasLeadingPipe ? 1 : 0;
  const lastCell = hasTrailingPipe ? segStarts.length - 1 : segStarts.length;
  if (lastCell <= firstCell) return null;
  if (!hasLeadingPipe && !hasTrailingPipe && lastCell - firstCell < 2) return null;

  const cells: RawCellSpan[] = [];
  for (let i = firstCell; i < lastCell; i++) {
    const start = segStarts[i]!;
    const end = segEnds[i]!;
    const raw = line.slice(start, end);
    const trimmed = raw.trim();
    const lead = trimmed.length ? raw.indexOf(trimmed) : 0;
    cells.push({
      start,
      end,
      trimmed,
      trimmedStart: start + lead,
      trimmedEnd: start + lead + trimmed.length,
    });
  }
  const isDelimiter = cells.every((cell) => DELIMITER_CELL.test(cell.trimmed));
  return { prefix, pipePositions, hasLeadingPipe, hasTrailingPipe, cells, isDelimiter };
}

function buildCanonicalLine(line: string, parsed: ParsedRawTableLine): CanonicalLineMap {
  let canonical = '';
  const charStart: number[] = [];
  const charEnd: number[] = [];
  const pushChar = (ch: string, start: number, end: number) => {
    canonical += ch;
    charStart.push(start);
    charEnd.push(end);
  };

  for (let i = 0; i < parsed.prefix.length; i++) pushChar(parsed.prefix[i]!, i, i + 1);
  const leadingPipePos = parsed.hasLeadingPipe ? parsed.pipePositions[0]! : parsed.prefix.length;
  pushChar('|', leadingPipePos, Math.min(line.length, leadingPipePos + (parsed.hasLeadingPipe ? 1 : 0)));

  for (let c = 0; c < parsed.cells.length; c++) {
    const cell = parsed.cells[c]!;
    const spaceBefore = Math.max(cell.start, cell.trimmedStart - 1);
    pushChar(' ', spaceBefore, cell.trimmedStart);

    if (parsed.isDelimiter) {
      const match = DELIMITER_CELL.exec(cell.trimmed)!;
      const leftColon = match[1]!;
      const dashes = match[2]!;
      const rightColon = match[3]!;
      let cursor = cell.trimmedStart;
      if (leftColon) { pushChar(':', cursor, cursor + 1); cursor++; }
      const dashStart = cursor;
      const dashEnd = cursor + dashes.length;
      for (let d = 0; d < 3; d++) pushChar('-', dashStart, dashEnd);
      cursor = dashEnd;
      if (rightColon) pushChar(':', cursor, cursor + 1);
    } else {
      for (let i = 0; i < cell.trimmed.length; i++) {
        pushChar(cell.trimmed[i]!, cell.trimmedStart + i, cell.trimmedStart + i + 1);
      }
    }

    const spaceAfterEnd = Math.min(cell.end, cell.trimmedEnd + 1);
    pushChar(' ', cell.trimmedEnd, spaceAfterEnd);

    const pipeAfterIndex = parsed.hasLeadingPipe ? c + 1 : c;
    const rawPipePos = parsed.pipePositions[pipeAfterIndex];
    if (rawPipePos !== undefined) pushChar('|', rawPipePos, rawPipePos + 1);
    else pushChar('|', cell.end, cell.end);
  }

  return { canonical, rawLength: line.length, charStart, charEnd };
}

export interface CanonicalDocument {
  lines: string[];
  maps: (CanonicalLineMap | undefined)[];
}

/** Canonicalize Markdown table blocks (outside fenced code) while preserving exact line counts and column maps. */
export function canonicalizeMarkdownTables(lines: readonly string[]): CanonicalDocument {
  const outLines = [...lines];
  const maps = new Array<CanonicalLineMap | undefined>(lines.length);
  const parsed = new Array<ParsedRawTableLine | null>(lines.length).fill(null);

  let fenceChar = '';
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (fenceChar) {
      const closeMatch = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).exec(line);
      if (closeMatch) { fenceChar = ''; fenceLen = 0; }
      continue;
    }
    const openMatch = FENCE_OPEN.exec(line);
    if (openMatch) {
      const marker = openMatch[1] ?? openMatch[2]!;
      fenceChar = marker[0]!;
      fenceLen = marker.length;
      continue;
    }
    parsed[i] = parseRawTableLine(line);
  }

  let i = 0;
  while (i < lines.length) {
    if (!parsed[i]) { i++; continue; }
    let end = i;
    let hasDelimiter = false;
    while (end < lines.length && parsed[end]) {
      if (parsed[end]!.isDelimiter) hasDelimiter = true;
      end++;
    }
    if (end - i >= 2 && hasDelimiter) {
      for (let k = i; k < end; k++) {
        const mapped = buildCanonicalLine(lines[k]!, parsed[k]!);
        outLines[k] = mapped.canonical;
        maps[k] = mapped;
      }
    }
    i = end;
  }

  return { lines: outLines, maps };
}

/** Project a zero-based [from, to) range on the canonical line back to the original raw line. */
export function mapCanonicalRangeToRaw(map: CanonicalLineMap, from: number, to: number): { from: number; to: number } | null {
  if (from >= to) return null;
  const maxC = map.canonical.length;
  const startIndex = Math.max(0, Math.min(maxC - 1, from));
  const endIndex = Math.max(startIndex, Math.min(maxC - 1, to - 1));
  const rawFrom = map.charStart[startIndex] ?? 0;
  const rawTo = map.charEnd[endIndex] ?? map.rawLength;
  const clampedFrom = Math.max(0, Math.min(map.rawLength, rawFrom));
  const clampedTo = Math.max(clampedFrom, Math.min(map.rawLength, rawTo));
  return clampedFrom < clampedTo ? { from: clampedFrom, to: clampedTo } : null;
}
