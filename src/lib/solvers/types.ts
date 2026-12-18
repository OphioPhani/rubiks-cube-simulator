export interface SolverStageResult {
  name: string;
  moveCount: number;
}

export interface StateSolveResult<TMove> {
  moves: TMove[];
  stages: SolverStageResult[];
  verified: boolean;
  ms: number;
  error?: string;
}
