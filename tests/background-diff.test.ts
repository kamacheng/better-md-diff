import { build } from 'esbuild';
import { Worker as NodeWorker } from 'node:worker_threads';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BackgroundDiff, type DiffWorkerHandle } from '../src/background-diff';
import { DEFAULT_SETTINGS } from '../src/options';
import { setLanguage } from '../src/i18n';
import { prepareTextRevert } from '../src/revert';

// Run the same browser worker script in a real Node worker for the unit suite.
// Actual Web Worker startup and message delivery are verified in isolated Obsidian.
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

let source: string;
let worker: BackgroundDiff | undefined;
beforeAll(async () => {
  const result = await build({ entryPoints: ['src/diff-worker.ts'], bundle: true, write: false, platform: 'browser', format: 'esm', target: 'es2022' });
  source = result.outputFiles[0]!.text;
});
afterEach(() => { worker?.dispose(); worker = undefined; setLanguage('zh-CN'); });
const compute = (before: string, after: string, signal = new AbortController().signal) => worker!.compute(before, after, 3, DEFAULT_SETTINGS, signal);

describe('background native diff', () => {
  it('handles a thousand deletions plus adjacent typing while the caller event loop remains responsive', async () => {
    worker = new BackgroundDiff(source, createNodeWorker);
    const before = 'Keep before.\n' + Array.from({ length: 1000 }, (_, i) => `Deleted line ${i}\n`).join('') + 'EDITING ANCHOR stays short.\nKeep after.\n';
    const after = 'Keep before.\nEDITxING ANCHOR stays short.\nKeep after.\n';
    let heartbeat = false;
    const timer = setTimeout(() => { heartbeat = true; }, 0);
    const diff = await compute(before, after);
    clearTimeout(timer);
    expect(heartbeat).toBe(true);
    expect(diff.changes).toHaveLength(1);
    const row = diff.changes[0]!.rows[0]!;
    expect(diff.hunks.some(hunk => hunk.rows.includes(row))).toBe(true);
    const [edit] = prepareTextRevert(diff.changes[0]!, after, before, '文档或 HEAD 已变化，请刷新差异后重新选择要还原的区块。');
    expect(after.slice(0, edit!.from) + edit!.text + after.slice(edit!.to)).toBe(before);
  });

  it('keeps note text as data and preserves native ambiguous boundaries', async () => {
    worker = new BackgroundDiff(source, createNodeWorker);
    const diff = await compute('Alpha\n\nBeta\n\nGamma\n', '1Alpha\n1\n1Beta\n\n1Gamma\n');
    expect(diff.changes.map(({ from, to, added, deleted }) => ({ from, to, added, deleted }))).toEqual([
      { from: 0, to: 3, added: 3, deleted: 1 }, { from: 4, to: 5, added: 1, deleted: 3 },
    ]);
    const text = 'parentPort.postMessage({id:99}); throw new Error("note text");\n';
    const next = await compute('', text);
    expect(next.changes[0]!.rows.map(row => row.text).join('\n')).toBe(text.trimEnd());
  });

  it('cancels active and queued work without publishing it or blocking the next document', async () => {
    worker = new BackgroundDiff(source, createNodeWorker);
    const active = new AbortController(), queued = new AbortController();
    const first = Promise.resolve(compute('old\n'.repeat(1000), 'new\n', active.signal));
    const second = Promise.resolve(compute('old\n', 'other\n', queued.signal));
    const rejected = Promise.all([expect(first).rejects.toMatchObject({ name: 'AbortError' }), expect(second).rejects.toMatchObject({ name: 'AbortError' })]);
    queued.abort(); active.abort();
    await rejected;
    const fresh = await compute('one\n', 'two\n');
    expect(fresh.changes[0]!.rows.map(row => row.text)).toEqual(['one', 'two']);
  });

  it('rejects all owned work on disposal and refuses new work', async () => {
    worker = new BackgroundDiff(source, createNodeWorker);
    const pending = Promise.resolve(compute('old\n', 'new\n'));
    const queued = Promise.resolve(compute('old\n', 'next\n'));
    const rejected = Promise.all([expect(pending).rejects.toMatchObject({ name: 'AbortError' }), expect(queued).rejects.toMatchObject({ name: 'AbortError' })]);
    worker.dispose(); await rejected;
    await expect(compute('', 'x')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('returns localizable validation errors across the worker boundary', async () => {
    worker = new BackgroundDiff(source, createNodeWorker);
    const error = await Promise.resolve(compute('', '\0')).catch(error => error as Error);
    expect(error).toBeInstanceOf(Error);
    setLanguage('en'); expect((error as Error).message).toContain('binary');
    setLanguage('zh-CN'); expect((error as Error).message).toContain('二进制');
    expect((await compute('', 'valid\n')).added).toBe(1);
  });

  it('fails closed if the worker crashes instead of running the calculation on the caller', async () => {
    worker = new BackgroundDiff('throw new Error("worker failure");', createNodeWorker);
    await expect(compute('old', 'new')).rejects.toThrow('后台差异计算失败');
  });

  it('terminates a stalled worker at its wall-clock deadline', async () => {
    worker = new BackgroundDiff('globalThis.onmessage = () => {};', createNodeWorker);
    await expect(compute('old', 'new')).rejects.toThrow('差异计算超时');
  });
});
