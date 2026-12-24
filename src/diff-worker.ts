import { computeDiff } from './diff';
import { LocalizedError } from './i18n';
import type { DiffWorkerRequest, DiffWorkerResponse } from './background-diff';

self.onmessage = (event: MessageEvent<DiffWorkerRequest>) => {
  const request = event.data;
  let response: DiffWorkerResponse;
  try {
    response = { id: request.id, diff: computeDiff(request.before, request.after, request.context, request.limits, 5_000) };
  } catch (error) {
    response = error instanceof LocalizedError
      ? { id: request.id, error: error.key, values: error.values }
      : { id: request.id, error: '无法计算差异。' };
  }
  self.postMessage(response);
};
