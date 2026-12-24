import { build } from 'esbuild';
import { Worker as NodeWorker } from 'node:worker_threads';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BackgroundDiff, type DiffWorkerHandle } from '../src/background-diff';
import { computeDiff, normalizeText } from '../src/diff';
import { DEFAULT_SETTINGS } from '../src/options';
import { prepareChangeRevert, type RevertEdit } from '../src/revert';
import { DiffStore, type ReadyDiffState } from '../src/store';
import { canonicalizeMarkdownTables } from '../src/table-normalize';

function applyEdits(text: string, edits: readonly RevertEdit[]): string {
  for (const edit of [...edits].sort((a, b) => b.from - a.from)) text = text.slice(0, edit.from) + edit.text + text.slice(edit.to);
  return text;
}

function createNodeWorker(script: string): DiffWorkerHandle {
  const bridge = 'import {parentPort} from "node:worker_threads"; globalThis.self = globalThis; globalThis.postMessage = data => parentPort.postMessage(data); parentPort.on("message", data => globalThis.onmessage({data}));\n';
  const thread = new NodeWorker(new URL(`data:text/javascript;base64,${Buffer.from(bridge + script).toString('base64')}`));
  return {
    postMessage: request => thread.postMessage(request),
    onMessage: listener => { thread.on('message', listener); },
    onError: listener => { thread.on('error', listener); thread.on('exit', listener); },
    terminate: () => { void thread.terminate(); },
  };
}

const COMPACT_TABLE = [
  '| [游戏流程-PRD](../../_PRD/游戏流程-PRD.md) | 调整内容 |',
  '| --- | --- |',
  '| §6.3 详情面板 | 右侧排行与结算详情原位切换；按小局查看自家金币变化，展开后按座次查看玩家收支 |',
  '| §6.4 番型显示 | 移除和牌者旁的叹号和役种气泡；和牌者卡片左侧展示全部役种和番数，右侧展示金币计算 |',
  '',
].join('\n');

const PADDED_TABLE = [
  '| [游戏流程-PRD](../../_PRD/游戏流程-PRD.md) | 调整内容                                          |',
  '| ------------------------------------ | ------------------------------------------------- |',
  '| §6.3 详情面板                            | 右侧排行与结算详情原位切换；按小局查看自家金币变化，展开后按座次查看玩家收支          |',
  '| §6.4 番型显示                            | 移除和牌者旁的叹号和役种气泡；和牌者卡片左侧展示全部役种和番数，右侧展示金币计算 |',
  '',
].join('\n');

const PADDED_AND_EDITED_TABLE = [
  '| [游戏流程-PRD](../../_PRD/游戏流程-PRD.md) | 调整内容                                          |',
  '| ------------------------------------ | ------------------------------------------------- |',
  '| §6.3 详情面板                            | 右侧排行与结算详情原位切换；按小局查看自家金币变化，展开后按座次查看玩家收支          |',
  '| §6.4 番型显示                            | 移除和牌者旁的叹号和役种气泡；和牌者卡片下方以通栏展示全部役种和番数，底部展示应得金币算式 |',
  '',
].join('\n');

describe('Markdown table canonicalization', () => {
  it('canonicalizes alignment padding, stretched delimiters, quotes, escaped pipes, and empty cells', () => {
    const raw = [
      '> | [[页面\\|别名]]     |   | 值   |',
      '> | :----------- | :---: | ------: |',
      '> | 1            |       | 2       |',
    ];
    expect(canonicalizeMarkdownTables(raw).lines).toEqual([
      '> | [[页面\\|别名]] |  | 值 |',
      '> | :--- | :---: | ---: |',
      '> | 1 |  | 2 |',
    ]);
  });

  it('skips tables inside fenced code blocks without letting inline triple backticks swallow later tables', () => {
    const lines = [
      '```markdown',
      '| A     | B     |',
      '| ----- | ----- |',
      '```',
      '~~~md',
      '| C     | D     |',
      '| ----- | ----- |',
      '~~~',
      '```inline```',
      '| E     | F     |',
      '| ----- | ----- |',
    ];
    expect(canonicalizeMarkdownTables(lines).lines).toEqual([
      '```markdown',
      '| A     | B     |',
      '| ----- | ----- |',
      '```',
      '~~~md',
      '| C     | D     |',
      '| ----- | ----- |',
      '~~~',
      '```inline```',
      '| E | F |',
      '| --- | --- |',
    ]);
  });

  it('leaves standalone pipe lines without a delimiter row untouched', () => {
    const lines = ['| A     | B     |', 'plain | text   |'];
    expect(canonicalizeMarkdownTables(lines).lines).toEqual(lines);
  });
});

describe('diff ignoreTablePadding option', () => {
  it('ignores pure Live Preview alignment padding when enabled and reports all rows when disabled', () => {
    const ignored = computeDiff(COMPACT_TABLE, PADDED_TABLE, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true });
    expect(ignored.changes).toEqual([]);
    expect(ignored.hunks).toEqual([]);
    expect(ignored.added).toBe(0);
    expect(ignored.deleted).toBe(0);

    const raw = computeDiff(COMPACT_TABLE, PADDED_TABLE, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: false });
    expect(raw.changes).toHaveLength(1);
    expect(raw.added).toBe(4);
    expect(raw.deleted).toBe(4);
  });

  it('isolates real cell edits and maps inline highlights back to raw padded columns without highlighting padding spaces', () => {
    const diff = computeDiff(COMPACT_TABLE, PADDED_AND_EDITED_TABLE, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true });
    expect(diff.changes).toMatchObject([{ kind: 'modified', from: 3, to: 4, added: 1, deleted: 1 }]);
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0]!.rows.slice(0, 3).every((row) => row.kind === 'context')).toBe(true);

    const deleted = diff.changes[0]!.rows.find((row) => row.kind === 'deleted')!;
    const added = diff.changes[0]!.rows.find((row) => row.kind === 'added')!;
    expect(deleted.inlineChanges?.map(({ from, to }) => deleted.text.slice(from, to))).toEqual(['左侧', '右侧展示金币计算']);
    expect(added.inlineChanges?.map(({ from, to }) => added.text.slice(from, to))).toEqual(['下方以通栏', '底部展示应得金币算式']);
    expect(added.inlineChanges?.some(({ from, to }) => /^\s+$/.test(added.text.slice(from, to)))).toBe(false);
  });

  it('keeps delimiter alignment changes, column changes, fenced tables, and EOF newline edits visible', () => {
    const alignChanged = computeDiff('| A | B |\n| --- | --- |\n', '| A   | B   |\n| :---: | ---: |\n');
    expect(alignChanged.changes).toMatchObject([{ kind: 'modified', from: 1, to: 2, added: 1, deleted: 1 }]);

    const colChanged = computeDiff('| A | B |\n| --- | --- |\n', '| A | B | C |\n| --- | --- | --- |\n');
    expect(colChanged.changes).toHaveLength(1);
    expect(colChanged.added).toBe(2);

    const fenced = computeDiff('```md\n| A | B |\n| --- | --- |\n```\n', '```md\n| A   | B   |\n| --- | --- |\n```\n');
    expect(fenced.changes).toMatchObject([{ kind: 'modified', from: 1, to: 2, added: 1, deleted: 1 }]);

    const eof = computeDiff('| A | B |\n| --- | --- |\n', '| A   | B   |\n| ----- | ----- |');
    expect(eof.changes).toMatchObject([{ kind: 'modified', from: 1, to: 2, added: 1, deleted: 1 }]);
    expect(eof.changes[0]!.rows.find((row) => row.kind === 'added')?.noNewline).toBe(true);
  });

  it('reverts a single modified row inside a padded table safely back to HEAD', () => {
    const diff = computeDiff(COMPACT_TABLE, PADDED_AND_EDITED_TABLE, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true });
    const snapshot: ReadyDiffState = {
      status: 'ready',
      path: 'table.md',
      current: normalizeText(PADDED_AND_EDITED_TABLE),
      baseline: { content: COMPACT_TABLE, head: 'head-a', isNew: false },
      diff,
    };
    const edits = prepareChangeRevert(snapshot, diff.changes[0]!, PADDED_AND_EDITED_TABLE, snapshot.baseline);
    const restored = applyEdits(PADDED_AND_EDITED_TABLE, edits);
    expect(restored.split('\n')[3]).toBe(COMPACT_TABLE.split('\n')[3]);
    expect(computeDiff(COMPACT_TABLE, restored, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true }).changes).toEqual([]);
  });

  it('recomputes in DiffStore when toggling ignoreTablePadding without another Git read', async () => {
    const read = vi.fn(async () => ({ content: COMPACT_TABLE, head: 'abc', isNew: false }));
    const store = new DiffStore(read, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true });
    await store.refresh('table.md', PADDED_TABLE);
    const initial = store.get('table.md');
    expect(initial?.status === 'ready' && initial.diff.changes).toEqual([]);

    await store.updatePresentation(3, { ...DEFAULT_SETTINGS, ignoreTablePadding: false });
    const raw = store.get('table.md');
    expect(raw?.status === 'ready' && raw.diff.added).toBe(4);

    await store.updatePresentation(3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true });
    const clean = store.get('table.md');
    expect(clean?.status === 'ready' && clean.diff.changes).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
    store.dispose();
  });
});

describe('background worker ignoreTablePadding', () => {
  let source: string;
  let worker: BackgroundDiff | undefined;

  beforeAll(async () => {
    const result = await build({ entryPoints: ['src/diff-worker.ts'], bundle: true, write: false, platform: 'browser', format: 'esm', target: 'es2022' });
    source = result.outputFiles[0]!.text;
  });

  afterEach(() => { worker?.dispose(); worker = undefined; });

  it('forwards ignoreTablePadding across the worker boundary', async () => {
    worker = new BackgroundDiff(source, createNodeWorker);
    const clean = await worker.compute(COMPACT_TABLE, PADDED_TABLE, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: true }, new AbortController().signal);
    expect(clean.changes).toEqual([]);
    const raw = await worker.compute(COMPACT_TABLE, PADDED_TABLE, 3, { ...DEFAULT_SETTINGS, ignoreTablePadding: false }, new AbortController().signal);
    expect(raw.added).toBe(4);
  });
});
