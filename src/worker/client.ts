import * as Comlink from 'comlink';
import type {
  FeasibilityInput,
  FeasibilityResult,
  RoadWidthSensitivityRow,
} from '../engine';
import type { GeometryWorkerApi } from './geometry.worker';

let workerInstance: Worker | null = null;
let proxy: Comlink.Remote<GeometryWorkerApi> | null = null;

function getWorker(): Comlink.Remote<GeometryWorkerApi> {
  if (!proxy) {
    workerInstance = new Worker(new URL('./geometry.worker.ts', import.meta.url), {
      type: 'module',
    });
    proxy = Comlink.wrap<GeometryWorkerApi>(workerInstance);
  }
  return proxy;
}

let latestJobId = 0;
let rafHandle: number | null = null;
let pendingCall: {
  input: FeasibilityInput;
  onResult: (result: FeasibilityResult) => void;
  onError: (err: Error) => void;
} | null = null;

export function cancelPendingEvaluation(): void {
  latestJobId++;
  pendingCall = null;
  if (rafHandle !== null) {
    cancelAnimationFrame(rafHandle);
    rafHandle = null;
  }
}

export function scheduleEvaluation(
  input: FeasibilityInput,
  onResult: (result: FeasibilityResult) => void,
  onError: (err: Error) => void
): void {
  if (typeof requestAnimationFrame !== 'function' || typeof Worker === 'undefined') {
    return;
  }
  pendingCall = { input, onResult, onError };
  if (rafHandle !== null) return;

  rafHandle = requestAnimationFrame(async () => {
    rafHandle = null;
    const call = pendingCall;
    pendingCall = null;
    if (!call) return;

    const jobId = ++latestJobId;
    try {
      const result = await getWorker().evaluate(call.input);
      // Cancel stale results if a newer edit occurred while worker was computing
      if (jobId === latestJobId) {
        call.onResult(result);
      }
    } catch (err) {
      if (jobId === latestJobId) {
        call.onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export async function runRoadSensitivityWorker(
  input: FeasibilityInput,
  edgeIndex: number,
  widths?: number[]
): Promise<RoadWidthSensitivityRow[]> {
  return getWorker().evaluateRoadSensitivity(input, edgeIndex, widths);
}

export function terminateWorker(): void {
  if (rafHandle !== null) {
    cancelAnimationFrame(rafHandle);
    rafHandle = null;
  }
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
    proxy = null;
  }
}
