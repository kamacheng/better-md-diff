import { assertTextSize, computeDiff, normalizeText, type DocumentDiff } from './diff';
import { DEFAULT_SETTINGS, type DocumentLimits } from './options';
import type { BaselineRead, GitBaseline } from './git';
import { t } from './i18n';
import type { DiffComputation } from './background-diff';

export type DiffState =
  | { status: 'ready'; path: string; current: string; baseline: GitBaseline; diff: DocumentDiff }
  | { status: 'pending'; path: string }
  | { status: 'error'; path: string; message: string };

export type ReadyDiffState = Extract<DiffState, { status: 'ready' }>;

type Listener = (path: string) => void;
interface Calculation {
  current: string;
  baseline: GitBaseline;
  presentation: number;
  controller: AbortController;
  result: DocumentDiff | Promise<DocumentDiff>;
}

export class DiffStore {
  private states = new Map<string, DiffState>();
  private baselines = new Map<string, GitBaseline>();
  private requests = new Map<string, Promise<GitBaseline>>();
  private revisions = new Map<string, number>();
  private listeners = new Set<Listener>();
  private disposed = false;
  private nextRevision = 0;
  private presentation = 0;
  private renderedPresentation = new Map<string, number>();
  private calculations = new Map<string, Calculation>();

  private limits: DocumentLimits;
  constructor(private readonly readBaseline: (path: string) => Promise<GitBaseline>, private contextLines = 3,
    limits: DocumentLimits = DEFAULT_SETTINGS,
    private readonly calculate: DiffComputation = (before, after, context, limits) => computeDiff(before, after, context, limits)) {
    this.limits = { maxFileMiB: limits.maxFileMiB, maxLines: limits.maxLines, ignoreTablePadding: Boolean(limits.ignoreTablePadding) };
  }

  get(path: string): DiffState | undefined { return this.states.get(path); }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async refresh(path: string, current: string, force = false, readBaseline: BaselineRead = this.readBaseline): Promise<void> {
    if (this.disposed) return;
    const revision = ++this.nextRevision;
    this.revisions.set(path, revision);
    let calculation: Calculation | undefined;
    try {
      assertTextSize(current, this.limits);
      current = normalizeText(current);
      if (this.calculations.get(path)?.current !== current) this.cancelCalculation(path);
      let baseline = !force && !this.requests.has(path) ? this.baselines.get(path) : undefined;
      if (!baseline) {
        let request = this.requests.get(path);
        if (!request) {
          request = readBaseline(path);
          this.requests.set(path, request);
          // Observe both branches, and don't let a forgotten request restore stale cache entries.
          void request.then((result) => {
            if (this.requests.get(path) === request) {
              this.baselines.set(path, result);
              this.requests.delete(path);
            }
          }, () => {
            if (this.requests.get(path) === request) {
              this.baselines.delete(path);
              this.requests.delete(path);
            }
          });
        }
        baseline = await request;
      }
      if (this.disposed || this.revisions.get(path) !== revision) return;
      assertTextSize(current, this.limits);
      assertTextSize(baseline.content, this.limits);
      const previous = this.states.get(path);
      if (previous?.status === 'ready' && this.renderedPresentation.get(path) === this.presentation
        && previous.current === current && previous.baseline.content === baseline.content && previous.baseline.head === baseline.head && previous.baseline.isNew === baseline.isNew) return;
      calculation = this.calculations.get(path);
      if (!calculation || calculation.current !== current || calculation.presentation !== this.presentation
        || calculation.baseline.content !== baseline.content || calculation.baseline.head !== baseline.head || calculation.baseline.isNew !== baseline.isNew) {
        this.cancelCalculation(path);
        const controller = new AbortController();
        calculation = { current, baseline, presentation: this.presentation, controller,
          result: this.calculate(baseline.content, current, this.contextLines, this.limits, controller.signal) };
        this.calculations.set(path, calculation);
      }
      let diff: DocumentDiff;
      if (calculation.result instanceof Promise) {
        if (this.states.get(path)?.status !== 'pending') {
          this.states.set(path, { status: 'pending', path }); this.emit(path);
        }
        diff = await calculation.result;
      } else diff = calculation.result;
      if (this.disposed || this.revisions.get(path) !== revision) return;
      this.renderedPresentation.set(path, calculation.presentation);
      this.states.set(path, { status: 'ready', path, current, baseline, diff });
    } catch (error) {
      if (this.disposed || this.revisions.get(path) !== revision) return;
      this.cancelCalculation(path);
      this.states.set(path, this.errorState(path, error));
    } finally {
      if (calculation && this.calculations.get(path) === calculation && this.revisions.get(path) === revision) this.calculations.delete(path);
    }
    this.emit(path);
  }

  async updatePresentation(contextLines: number, limits: DocumentLimits = this.limits): Promise<void> {
    if (this.disposed) return;
    const nextLimits: DocumentLimits = {
      maxFileMiB: limits.maxFileMiB,
      maxLines: limits.maxLines,
      ignoreTablePadding: Boolean(limits.ignoreTablePadding),
    };
    const changed = contextLines !== this.contextLines
      || nextLimits.maxFileMiB !== this.limits.maxFileMiB
      || nextLimits.maxLines !== this.limits.maxLines
      || nextLimits.ignoreTablePadding !== this.limits.ignoreTablePadding;
    this.contextLines = contextLines;
    this.limits = nextLimits;
    if (changed) this.presentation++;
    const updates: Promise<void>[] = [];
    for (const [path, state] of this.states) {
      const current = state.status === 'ready' ? state.current : this.calculations.get(path)?.current;
      if (changed && current !== undefined) updates.push(this.refresh(path, current));
      else this.emit(path);
    }
    await Promise.all(updates);
  }

  private cancelCalculation(path: string): void {
    const calculation = this.calculations.get(path);
    this.calculations.delete(path);
    calculation?.controller.abort();
  }

  private errorState(path: string, error: unknown): DiffState {
    return { status: 'error', path, get message() { return error instanceof Error ? error.message : t('无法计算差异。'); } };
  }

  reportError(path: string, message: string): void {
    if (this.disposed) return;
    this.revisions.set(path, ++this.nextRevision);
    this.cancelCalculation(path);
    this.states.set(path, { status: 'error', path, message });
    this.emit(path);
  }

  private emit(path: string): void {
    for (const listener of this.listeners) listener(path);
  }

  forget(path: string): void {
    this.revisions.delete(path);
    this.cancelCalculation(path);
    this.renderedPresentation.delete(path);
    this.requests.delete(path);
    this.baselines.delete(path);
    this.states.delete(path);
    this.emit(path);
  }

  dispose(): void {
    this.disposed = true;
    for (const path of this.calculations.keys()) this.cancelCalculation(path);
    this.renderedPresentation.clear();
    this.listeners.clear();
    this.requests.clear();
    this.baselines.clear();
    this.states.clear();
    this.revisions.clear();
  }
}
