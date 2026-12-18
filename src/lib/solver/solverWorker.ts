import type { CubieState } from '../cubeState';
import type { GearMove, GearPieceState } from '../gearCube';
import type { PyraminxMove, PyraminxPieceState } from '../masterPyraminx';
import type {
  GenericPuzzleMode,
  TwistyMove,
  TwistyPieceState,
} from '../puzzles/types';
import {
  solveGearCubeState,
  solveMasterPyraminxState,
  solveTwistyPuzzleState,
  type StateSolveResult,
} from '../solvers';
import { solveCube, type SolveRequest, type SolveResponse } from './cubeSolver';

export type WorkerSolveRequest =
  | SolveRequest
  | {
      kind: 'rubik-3x3';
      requestId: number;
      cubies: CubieState[];
    }
  | {
      kind: 'master-pyraminx';
      requestId: number;
      pieces: PyraminxPieceState[];
    }
  | {
      kind: 'gear-cube';
      requestId: number;
      pieces: GearPieceState[];
    }
  | {
      kind: 'twisty';
      requestId: number;
      mode: GenericPuzzleMode;
      pieces: TwistyPieceState[];
    };

export type WorkerSolveResponse =
  | SolveResponse
  | {
      kind: 'rubik-3x3';
      requestId: number;
      result: SolveResponse;
    }
  | {
      kind: 'master-pyraminx';
      requestId: number;
      result: StateSolveResult<PyraminxMove>;
    }
  | {
      kind: 'gear-cube';
      requestId: number;
      result: StateSolveResult<GearMove>;
    }
  | {
      kind: 'twisty';
      requestId: number;
      result: StateSolveResult<TwistyMove>;
    };

self.addEventListener('message', (event: MessageEvent<WorkerSolveRequest>) => {
  const payload = event.data;

  if (!('kind' in payload)) {
    let response: SolveResponse;
    try {
      response = solveCube(payload.cubies);
    } catch (err) {
      response = {
        success: false,
        error: err instanceof Error ? err.message : 'Unexpected solver error',
      };
    }
    self.postMessage(response);
    return;
  }

  switch (payload.kind) {
    case 'rubik-3x3': {
      let result: SolveResponse;
      try {
        result = solveCube(payload.cubies);
      } catch (err) {
        result = {
          success: false,
          error: err instanceof Error ? err.message : 'Unexpected solver error',
        };
      }
      self.postMessage({
        kind: 'rubik-3x3',
        requestId: payload.requestId,
        result,
      } satisfies WorkerSolveResponse);
      return;
    }

    case 'master-pyraminx': {
      let result: StateSolveResult<PyraminxMove>;
      try {
        result = solveMasterPyraminxState(payload.pieces);
      } catch (err) {
        result = {
          verified: false,
          moves: [],
          stages: [],
          ms: 0,
          error: err instanceof Error ? err.message : 'Master Pyraminx solver error',
        };
      }
      self.postMessage({
        kind: 'master-pyraminx',
        requestId: payload.requestId,
        result,
      } satisfies WorkerSolveResponse);
      return;
    }

    case 'gear-cube': {
      let result: StateSolveResult<GearMove>;
      try {
        result = solveGearCubeState(payload.pieces);
      } catch (err) {
        result = {
          verified: false,
          moves: [],
          stages: [],
          ms: 0,
          error: err instanceof Error ? err.message : 'Gear Cube solver error',
        };
      }
      self.postMessage({
        kind: 'gear-cube',
        requestId: payload.requestId,
        result,
      } satisfies WorkerSolveResponse);
      return;
    }

    case 'twisty': {
      let result: StateSolveResult<TwistyMove>;
      try {
        result = solveTwistyPuzzleState(payload.mode, payload.pieces);
      } catch (err) {
        result = {
          verified: false,
          moves: [],
          stages: [],
          ms: 0,
          error: err instanceof Error ? err.message : 'Twisty puzzle solver error',
        };
      }
      self.postMessage({
        kind: 'twisty',
        requestId: payload.requestId,
        result,
      } satisfies WorkerSolveResponse);
      return;
    }
  }
});
