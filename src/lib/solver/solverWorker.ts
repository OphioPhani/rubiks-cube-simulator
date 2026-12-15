import { solveCube, type SolveRequest, type SolveResponse } from './cubeSolver';

self.addEventListener('message', (event: MessageEvent<SolveRequest>) => {
  const { cubies } = event.data;
  let response: SolveResponse;

  try {
    response = solveCube(cubies);
  } catch (err) {
    response = {
      success: false,
      error: err instanceof Error ? err.message : 'Unexpected solver error',
    };
  }

  self.postMessage(response);
});
