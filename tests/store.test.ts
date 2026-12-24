import { describe, expect, it, vi } from 'vitest';
import { DiffStore } from '../src/store';
import type { GitBaseline } from '../src/git';
import { computeDiff, type DocumentDiff } from '../src/diff';
import { DEFAULT_SETTINGS } from '../src/options';

const baseline: GitBaseline = { content: 'old\n', head: 'abc', isNew: false };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe('diff snapshot store', () => {
  it('keeps asynchronous results pending and discards cancelled stale calculations', async () => {
    const first = deferred<DocumentDiff>(), second = deferred<DocumentDiff>();
    const signals: AbortSignal[] = [];
    const calculate = vi.fn((_before: string, _after: string, _context: number, _limits: unknown, signal: AbortSignal) => {
      signals.push(signal);
      return signals.length === 1 ? first.promise : second.promise;
    });
    const store = new DiffStore(async () => baseline, 3, DEFAULT_SETTINGS, calculate);
    const one = store.refresh('a.md', 'first\n');
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(1));
    expect(store.get('a.md')?.status).toBe('pending');
    const two = store.refresh('a.md', 'second\n');
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(2));
    expect(signals[0]!.aborted).toBe(true);
    second.resolve(computeDiff(baseline.content, 'second\n')); await two;
    first.resolve(computeDiff(baseline.content, 'first\n')); await one;
    expect(store.get('a.md')).toMatchObject({ status: 'ready', current: 'second\n' });
    store.dispose();
  });

  it('coalesces identical calculations while HEAD polling is in flight', async () => {
    const pending = deferred<DocumentDiff>();
    const calculate = vi.fn(() => pending.promise);
    const store = new DiffStore(async () => baseline, 3, DEFAULT_SETTINGS, calculate);
    const first = store.refresh('a.md', 'new\n');
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(1));
    const poll = store.refresh('a.md', 'new\n', true);
    await Promise.resolve(); await Promise.resolve();
    pending.resolve(computeDiff(baseline.content, 'new\n'));
    await Promise.all([first, poll]);
    expect(calculate).toHaveBeenCalledTimes(1);
    expect(store.get('a.md')).toMatchObject({ status: 'ready', current: 'new\n' });
    store.dispose();
  });

  it('cancels computation on forget and ignores a late result after reopening', async () => {
    const pending = deferred<DocumentDiff>();
    let signal: AbortSignal | undefined;
    const calculate = vi.fn((_before: string, _after: string, _context: number, _limits: unknown, nextSignal: AbortSignal) => {
      signal ??= nextSignal;
      return calculate.mock.calls.length === 1 ? pending.promise : computeDiff('old\n', 'fresh\n');
    });
    const store = new DiffStore(async () => baseline, 3, DEFAULT_SETTINGS, calculate);
    const old = store.refresh('a.md', 'stale\n');
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(1));
    store.forget('a.md'); expect(signal!.aborted).toBe(true);
    await store.refresh('a.md', 'fresh\n');
    pending.resolve(computeDiff('old\n', 'stale\n')); await old;
    expect(store.get('a.md')).toMatchObject({ status: 'ready', current: 'fresh\n' });
    store.dispose();
  });

  it('restarts pending computations with changed context without another Git read', async () => {
    const old = deferred<DocumentDiff>();
    const read = vi.fn(async () => ({ ...baseline, content: 'keep\nold\nend\n' }));
    let firstSignal: AbortSignal | undefined;
    const calculate = vi.fn((before: string, after: string, context: number, _limits: unknown, signal: AbortSignal) => {
      firstSignal ??= signal;
      return context === 3 ? old.promise : computeDiff(before, after, context);
    });
    const store = new DiffStore(read, 3, DEFAULT_SETTINGS, calculate);
    const pending = store.refresh('a.md', 'keep\nnew\nend\n');
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(1));
    await store.updatePresentation(0);
    expect(firstSignal!.aborted).toBe(true);
    old.resolve(computeDiff('keep\nold\nend\n', 'keep\nnew\nend\n')); await pending;
    const state = store.get('a.md');
    expect(state?.status === 'ready' && state.diff.hunks[0]!.rows.map(row => row.kind)).toEqual(['deleted', 'added']);
    expect(read).toHaveBeenCalledTimes(1);
    store.dispose();
  });

  it('reuses HEAD on edits and reloads on explicit refresh', async () => {
    const read = vi.fn(async () => baseline);
    const store = new DiffStore(read);
    await store.refresh('a.md', 'new\n');
    await store.refresh('a.md', 'newer\n');
    expect(read).toHaveBeenCalledTimes(1);
    await store.refresh('a.md', 'newer\n', true);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('applies changed limits to cached versions and recovers after raising them', async () => {
    const text = 'line\n'.repeat(25_000);
    const read = vi.fn(async () => ({ ...baseline, content: text }));
    const high = { maxFileMiB: 3, maxLines: 30_000 };
    const store = new DiffStore(read, 0, high);
    await store.refresh('large.md', `new\n${text}`);
    expect(store.get('large.md')?.status).toBe('ready');
    store.updatePresentation(0, { maxFileMiB: 2, maxLines: 20_000 });
    expect(store.get('large.md')?.status).toBe('error');
    store.updatePresentation(0, high);
    await store.refresh('large.md', `new\n${text}`);
    expect(store.get('large.md')?.status).toBe('ready');
    expect(read).toHaveBeenCalledTimes(1);
    store.dispose();
  });

  it('checks pending reads against the newest limits', async () => {
    const pending = deferred<GitBaseline>();
    const store = new DiffStore(() => pending.promise, 0, { maxFileMiB: 3, maxLines: 30_000 });
    const request = store.refresh('large.md', 'line\n'.repeat(25_000));
    store.updatePresentation(0, { maxFileMiB: 2, maxLines: 20_000 });
    pending.resolve({ ...baseline, content: '' });
    await request;
    expect(store.get('large.md')?.status).toBe('error');
    store.dispose();
  });

  it('updates presentation and context without new Git reads', async () => {
    const read = vi.fn(async () => ({ ...baseline, content: 'a\nold\nb\n' }));
    const store = new DiffStore(read);
    await store.refresh('a.md', 'a\nnew\nb\n');
    const notify = vi.fn(); store.subscribe(notify);
    store.updatePresentation(0);
    const state = store.get('a.md');
    expect(state?.status === 'ready' && state.diff.hunks[0]?.rows.map((row) => row.kind)).toEqual(['deleted', 'added']);
    store.updatePresentation(0);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('coalesces in-flight Git reads and ignores stale editor snapshots', async () => {
    const pending = deferred<GitBaseline>();
    const read = vi.fn(() => pending.promise);
    const store = new DiffStore(read);
    const first = store.refresh('a.md', 'first\n');
    const second = store.refresh('a.md', 'second\n');
    pending.resolve(baseline);
    await Promise.all([first, second]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(store.get('a.md')).toMatchObject({ status: 'ready', current: 'second\n' });
  });

  it('waits for an in-flight HEAD refresh rather than using an old cached baseline', async () => {
    const next = deferred<GitBaseline>();
    const read = vi.fn().mockResolvedValueOnce(baseline).mockReturnValueOnce(next.promise);
    const store = new DiffStore(read);
    await store.refresh('a.md', 'new\n');
    const poll = store.refresh('a.md', 'new\n', true);
    const edit = store.refresh('a.md', 'newest\n');
    next.resolve({ ...baseline, content: 'new\n', head: 'def' });
    await Promise.all([poll, edit]);
    expect(store.get('a.md')).toMatchObject({ status: 'ready', current: 'newest\n', baseline: { head: 'def' } });
  });

  it('does not notify for identical snapshots', async () => {
    const store = new DiffStore(async () => baseline);
    const listener = vi.fn(); store.subscribe(listener);
    await store.refresh('a.md', 'new\r\n');
    await store.refresh('a.md', 'new\n', true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('replaces stale diff with an error and recovers on retry', async () => {
    const read = vi.fn(async () => baseline);
    const store = new DiffStore(read);
    await store.refresh('a.md', 'new\n');
    read.mockRejectedValueOnce(new Error('not tracked'));
    await store.refresh('a.md', 'new\n', true);
    expect(store.get('a.md')).toMatchObject({ status: 'error', message: 'not tracked' });
    await store.refresh('a.md', 'new\n');
    expect(store.get('a.md')?.status).toBe('ready');
  });

  it('does not restore forgotten data after an in-flight read completes', async () => {
    const pending = deferred<GitBaseline>();
    const store = new DiffStore(() => pending.promise);
    const request = store.refresh('a.md', 'old');
    store.forget('a.md');
    pending.resolve(baseline);
    await request;
    expect(store.get('a.md')).toBeUndefined();
  });

  it('ignores an old request even if the path is reopened immediately', async () => {
    const old = deferred<GitBaseline>();
    const next = deferred<GitBaseline>();
    const read = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const store = new DiffStore(read);
    const first = store.refresh('a.md', 'stale');
    store.forget('a.md');
    const second = store.refresh('a.md', 'fresh');
    next.resolve(baseline); await second;
    old.resolve(baseline); await first;
    expect(store.get('a.md')).toMatchObject({ current: 'fresh' });
  });

  it('cleans up listeners and in-flight results on disposal', async () => {
    const pending = deferred<GitBaseline>();
    const store = new DiffStore(() => pending.promise);
    const listener = vi.fn(); store.subscribe(listener);
    const request = store.refresh('a.md', 'new');
    store.dispose(); pending.resolve(baseline); await request;
    expect(store.get('a.md')).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
  });
});
