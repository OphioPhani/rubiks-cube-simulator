# Project TODO Checklist

## Stage 1: 3D Rubik's Cube & Website Interface
- [x] Project setup with React, Vite, TypeScript, Three.js, React Three Fiber, Drei, Tailwind CSS v4, Lucide React
- [x] Modular component architecture (`Header`, `Controls`, `RubikCube`, `Cubie`)
- [x] 27 individual cubies with rounded colored stickers and dark plastic core
- [x] Independent camera orbit and zoom controls (`OrbitControls`)

## Stage 2: Cube Rotation Engine & Automatic Shuffling
- [x] Support all 18 standard moves (`U, D, L, R, F, B` × `1, ', 2`)
- [x] Smooth layer rotation animation with exact integer grid snapping
- [x] Sequential `MoveQueue` execution without overlapping moves
- [x] Random 20–25 move scramble generator and Shuffle button flow

## Stage 3: Kociemba Two-Phase Solver, Validation & Verification
- [x] Corner/edge coordinate model (`cubieModel.ts`) and pruning tables (`pruningTables.ts`)
- [x] Kociemba Two-Phase IDA* solver (`kociemba.ts`) with Phase 1 + Phase 2 search
- [x] Cube state validator (`cubeValidator.ts`) and solution verifier (`solutionVerifier.ts`)
- [x] Web Worker wrapper (`solverWorker.ts`) with inline fallback
- [x] Automated solver test suite (`test-solver.ts` — 10/10 passing)

## Stage 4: Automated 3D Solution Animation
- [x] Recover and repair `kociemba.ts` + fix rotation angle/axis sign and sticker geometry/orientation
- [x] Fix R3F `<CubeScene>` `useFrame` placement inside `<Canvas>` and `MoveQueue` lifecycle
- [x] Implement reusable `playbackState.ts` and `SolutionPlayer` (`solutionPlayer.ts`)
- [x] Connect `Solve` button: `Scrambled -> Calculating -> Solving -> Solved` with upfront verification
- [x] Live progress UI: move count, remaining moves, percentage complete, current move, progress bar
- [x] Consistent button enable/disable rules and rapid-click / unmount / cancellation guards
- [x] Automated Stage 4 test suite (`test-animation.ts` — 11/11 passing)
- [x] Enable `@tailwindcss/vite` in `vite.config.ts` and refine camera/Controls framing
- [x] Verify typecheck, lint, production build, and end-to-end browser playback

## Stage 5: Dynamic Speed, Pause & Resume (Next)
- [ ] Enable interactive speed slider (`0.0x` to `5.0x` in `0.5` increments) during playback
- [ ] Connect speed multiplier dynamically into `RubikCube` / `SolutionPlayer` without resetting cube state
- [ ] Add Pause / Resume controls (`0x` or explicit Pause button) cleanly preserving move queue & progress
- [ ] Add automated and E2E tests for dynamic speed changes and pause/resume
