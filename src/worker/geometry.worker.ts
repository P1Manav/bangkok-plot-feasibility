import * as Comlink from 'comlink';
import {
  evaluateFeasibility,
  evaluateRoadWidthSensitivity,
  type FeasibilityInput,
  type FeasibilityResult,
  type RoadWidthSensitivityRow,
} from '../engine';

const workerApi = {
  evaluate(input: FeasibilityInput): FeasibilityResult {
    return evaluateFeasibility(input);
  },
  evaluateRoadSensitivity(
    input: FeasibilityInput,
    edgeIndex: number,
    widths?: number[]
  ): RoadWidthSensitivityRow[] {
    return evaluateRoadWidthSensitivity(input, edgeIndex, widths);
  },
};

export type GeometryWorkerApi = typeof workerApi;

Comlink.expose(workerApi);
