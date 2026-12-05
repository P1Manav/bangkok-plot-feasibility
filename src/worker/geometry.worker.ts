import * as Comlink from 'comlink';
import { evaluateFeasibility, type FeasibilityInput, type FeasibilityResult } from '../engine';

const workerApi = {
  evaluate(input: FeasibilityInput): FeasibilityResult {
    return evaluateFeasibility(input);
  },
};

export type GeometryWorkerApi = typeof workerApi;

Comlink.expose(workerApi);
