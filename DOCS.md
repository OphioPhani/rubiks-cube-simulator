# CODEC // RUBIK'S CUBE SIMULATION SYSTEM — Technical Documentation

Complete end-to-end architecture, mathematics, rendering pipeline, solver, playback state machine, and UI reference for `/home/phani-chandra/Desktop/rubixcubewebsite`.

---

## 1. System Overview & Tech Stack

The **CODEC // RUBIK'S CUBE SIMULATION SYSTEM** is a 3D interactive Rubik's Cube simulator and automated solver built with a Metal Gear Solid Codec-inspired green tactical radar HUD.

| Layer | Technology | Purpose |
|---|---|---|
| Framework & Build | React 19, TypeScript, Vite 8 | Reactive UI shell, strict types, module Web Worker bundling |
| Primary 3D Engine | Three.js + `@react-three/fiber` + `@react-three/drei` | WebGL 27-cubie 3D rendering, lighting, shadows, `OrbitControls`, `AxisRings3D` |
| Automatic Fallback 3D | Custom HTML5 2D Software-3D Renderer (`FallbackCubeCanvas`) | Browser-adaptive fallback when WebGL is disabled or fails, sharing exact camera/cube/ring math |
| Solver | Kociemba Two-Phase IDA* (`kociemba.ts`, `pruningTables.ts`) | Background Web Worker solver with independent state validation & move verification |
| Styling & Icons | Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react` | Codec HUD design tokens, `Share Tech Mono` typography, CRT/radar overlays |
| Automated Tests | `tsx` standalone verification scripts (`test-*.ts`) | Stage 3 solver, Stage 4 rotation/navigation/handoff, and Stage 5 speed/pause suites |

---

## 2. End-to-End Execution Pipeline

```text
  [ User Interaction ]
     │
     ├─► SHUFFLE ──► generateScramble (20–25 moves) ──► RubikCube.animateMoves()
     │
     ├─► SOLVE ────► solverWorker (Web Worker) ──► validateCubeState()
     │                    ──► solveKociemba() (Phase 1 -> Phase 2)
     │                    ──► verifySolution() ──► SolutionPlayer.play()
     │
     ├─► SPEED (0.0×–5.0×) ──► speedControl.ts ──► Live duration/delay scaling & speed-0 freeze
     │
     ├─► MOVE HISTORY BAR ──► buildMoveNavigationSteps() ──► Animated forward/inverse turns
     │
     └─► RESET CAM / 'R' ──► 0.45s cubic ease-out back to neutral POV [4.9, 3.6, 7.9]
```

All cube mutations flow through a single logical move representation (`{ face, turn }` in `src/lib/cubeMoves.ts`) and commit atomically into `transformStore.ts` so logical cubie states and 3D visuals remain synchronized without frame-skipping or flicker.

---

## 3. 3D Scene, 27-Cubie Model & Zero-Flicker Sync

### 3.1 Cube Geometry & 6 Distinct Sticker Colors (`src/lib/cube.ts`, `src/lib/cubeState.ts`)
- A `3×3×3` matrix of **27 cubies** (`x, y, z ∈ {-1, 0, 1}`), each built from a shared `BoxGeometry` (`CUBIE_SIZE = 0.94`, dark plastic `#161618`) and rounded `RoundedBoxGeometry` stickers (`STICKER_SIZE = 0.72`, `STICKER_THICKNESS = 0.03`).
- Standard six-face color mapping (`FACE_COLORS`):
  - **U (Up / +Y)**: `#ffffff` (White)
  - **D (Down / -Y)**: `#ffd500` (Yellow)
  - **F (Front / +Z)**: `#009b48` (Green)
  - **B (Back / -Z)**: `#0051ba` (Blue)
  - **R (Right / +X)**: `#d91e2a` (Red)
  - **L (Left / -X)**: `#ff8a00` (Orange)
- `src/components/Cubie.tsx` shares module-level `cubieBoxGeometry`, `stickerGeometry`, `plasticMaterial`, and a color-cached `stickerMaterials` map across all 27 cubies to minimize GPU buffer and shader overhead.

### 3.2 Browser-Adaptive Renderer Selection (`src/lib/webglSupport.ts`, `src/components/RubikCube.tsx`, `src/components/FallbackCubeCanvas.tsx`)
- On mount, `detectWebGLSupport()` probes `webgl2` and `webgl` on a detached offscreen `<canvas>` and immediately releases any temporary context via `WEBGL_lose_context`.
- If WebGL is available, `<RubikCube>` mounts `<Canvas>` via `createResilientWebGLRenderer()` (retrying with conservative flags if needed) inside a `WebGLErrorBoundary`, and binds `webglcontextlost` / `webglcontextrestored` handlers.
- If WebGL is unavailable or fails to initialize, `<RubikCube>` automatically renders `<FallbackCubeCanvas>`—an interactive HTML5 2D perspective-projected Software-3D renderer sharing `cubiesRef`, `cubieTransforms`, `AnimationController`, `orientationStore`, `AxisRings3D` geometry, pointer drag orbit, pinch/wheel zoom, and `0.45s` smooth camera reset.

### 3.3 Atomic Zero-Flicker Move Completion (`src/lib/transformStore.ts`)
- During an active rotation, `CubeScene`'s single `useFrame` (or `FallbackCubeCanvas`'s `requestAnimationFrame` loop) steps the active `AnimationController` and writes intermediate `[position, rotation]` transforms into `cubieTransforms`, applying them imperatively via `applyAllCubieVisuals()`.
- On the exact completion frame (`finished === true`), `commitMove()` runs synchronously **before** rendering that frame:
  1. Updates `cubiesRef.current = result`.
  2. Calls `syncTransforms(result)`, which updates `cubieTransforms` (`rotation: [0, 0, 0]`, new `position`), updates `cubieStickerStates`, increments `stickerStateVersion`, and invokes `applyAllCubieVisuals()` so all Three.js `<Cubie>` groups and sticker meshes update together in the same tick.
  3. Avoids per-move React re-renders of `<RubikCube>`, `<Canvas>`, `<CubeScene>`, and `<Cubie>` (`App.tsx` stores constant `initialCubies` and `cubiesRef`, updating React state only for HUD counters and telemetry).

---

## 4. 3D Orthogonal X/Y/Z Axis Rings & Orientation HUD

- **3D Axis Rings (`src/components/AxisRings3D.tsx`)**:
  - Three concentric orthogonal rings surround the cube (`X` radius `2.72`, `Y` radius `2.82`, `Z` radius `2.92`) with 24 radial tick marks, origin pip, dynamic swept angle arc + tip indicator, radial stem, and boxed `X`/`Y`/`Z` sprite labels.
  - All geometries and materials are allocated once and cleaned up across React `<StrictMode>` replay and unmount, with `renderOrder`, `depthWrite: false`, and `polygonOffset` preventing Z-fighting or overlap flicker.
  - Arc color indicates sign: **Green (`#22c55e`)** for angles `>= 0°`, **Red (`#ef4444`)** for angles `< 0°`.
- **Singularity-Free Orientation Store (`src/lib/orientationStore.ts`)**:
  - Updated per frame from the camera quaternion without React re-renders, with deadband (`0.75°`) and boundary hysteresis (`1.2°` around `0°`, `178°` around `±180°`) to prevent sign oscillation at axis boundaries.
- **Codec Orientation HUD (`src/components/codec/OrientationHud.tsx`)**:
  - Subscribes directly to `orientationStore` using DOM refs (`xReadoutRef`, `yReadoutRef`, `zReadoutRef`, `azmReadoutRef`, `elvReadoutRef`, and SVG gimbal lines) for 60fps updates with zero React reconciliation cost.
  - Top-left (`ORIENTATION // XYZ`): live X, Y, Z degrees colored green (`+`) or red (`-`).
  - Bottom-left (`[data-testid="xyz-gimbal"]`): live 3D projection gimbal whose strokes stay locked to **Blue (`#3b82f6`) for X**, **Red (`#ef4444`) for Y**, and **Green (`#22c55e`) for Z**.

---

## 5. Scramble, Kociemba Two-Phase Solver & Verification

### 5.1 Scramble Generator (`src/lib/scrambleGenerator.ts`)
- Generates 20–25 move sequences from `MOVE_FACES` (`U, D, F, B, R, L`) and turns (`1`, `2`, `3` corresponding to `90°`, `180°`, `90° CCW`), preventing consecutive moves on the same face.

### 5.2 Solver Pipeline (`src/lib/solver/`)
1. **Background Web Worker (`solverWorker.ts`)**: Runs `solveCube()` off the main thread so the 3D scene and Codec UI remain responsive during search (with synchronous/timeout fallback if Workers are unavailable).
2. **State Conversion & Validation (`cubieModel.ts`, `cubeValidator.ts`)**: Converts the 27-cubie sticker model into corner/edge permutation and orientation coordinates (`CO`, `EO`, `UD`, `CP`, `EP`) and validates solvability (piece uniqueness, orientation parity, permutation parity).
3. **Kociemba Two-Phase IDA* (`kociemba.ts`, `pruningTables.ts`)**:
   - **Phase 1**: Searches all 18 face turns (`<U, D, R, L, F, B>`) using `coPrune`, `eoPrune`, and `udPrune` tables to reach the `G1` subgroup (`CO = 0`, `EO = 0`, U/D-slice edges in the middle slice).
   - **Phase 2**: Searches the 10 subgroup moves (`U, U2, U', D, D2, D', R2, L2, F2, B2`) using `cpPrune` and `epPrune` tables to reach the solved state (`CO=EO=CP=EP=0`, `UD=494`), merging adjacent same-face moves where applicable.
4. **Independent Verification (`solutionVerifier.ts`)**: Applies the candidate moves onto the logical cube state using `applyMoves()` and confirms `isSolved()` returns `true` before returning the solution for playback.

---

## 6. Rotation Engine, Speed 0–5 Calibration & Mid-Turn Pause/Resume

- **Rotation Engine (`src/lib/rotationEngine.ts`)**:
  - `createRotationController(move, cubies)` uses reusable Three.js `Vector3` and `Quaternion` scratch objects and smoothstep easing (`3t² - 2t³`) to rotate only the 9 cubies matching `isOnLayer(face, x, y, z)`.
  - Clockwise (`turn=1`) rotates `-π/2` rad around the outward face normal; double (`turn=2`) rotates `-π`; counter-clockwise (`turn=3`) rotates `+π/2`.
  - When `update(dt, { speed })` sees `speed === 0`, it returns `false` immediately without advancing `progress` or overwriting `transforms`, freezing the layer at its exact mid-turn angle.
- **Speed Calibration (`src/lib/speedControl.ts`)**:

| Speed | Label | 90° Move Duration | Inter-Move Delay | Behavior |
|---|---|---|---|---|
| `0.0×` | Paused | `∞` | `∞` | Genuine mid-turn pause; preserves angle, move index, & queue |
| `0.5×` | Very Slow | `1.10s` | `260ms` | Extremely slow; clearly observe every individual move |
| `1.0×` | Slow (Default) | `0.60s` | `120ms` | Default comfortable pace |
| `1.5×` | Steady | `0.42s` | `80ms` | Slightly faster |
| `2.0×` | Moderate | `0.30s` | `55ms` | Balanced moderate pace |
| `2.5×` | Medium-Fast | `0.22s` | `38ms` | Medium-fast playback |
| `3.0×` | Fast | `0.16s` | `25ms` | Fast playback |
| `3.5×` | Very Fast | `0.115s` | `15ms` | Very fast playback |
| `4.0×` | Extremely Fast | `0.080s` | `8ms` | Extremely fast playback |
| `4.5×` | Almost Instant | `0.052s` | `4ms` | Nearly instant transitions |
| `5.0×` | Maximum | `0.032s` | `0ms` | Rapid execution of all moves |

*(Double turns `U2/D2/L2/R2/F2/B2` multiply move duration by `1.3×`.)*

- **Playback Queue & Delay Preservation (`src/lib/moveQueue.ts`, `src/lib/solutionPlayer.ts`)**:
  - `MoveQueue` prevents overlapping animations via generation tokens.
  - `SolutionPlayer` tracks `delayRemainingFraction` across inter-move pauses and dynamically recalculates remaining wait times when speed changes between `0.5×` and `5.0×`, guaranteeing no skipped or repeated moves.

---

## 7. Move History Navigation & Neutral-POV Camera Reset

### 7.1 Segmented Move History Bar (`src/components/codec/MoveHistoryBar.tsx`, `src/lib/moveNavigation.ts`)
- Displays `N` equal interactive move segments (`1` through `N`) plus a `[ 0 / N ]` reset control, highlighting `completed`, `active` (green while moving, amber when paused), and `upcoming` segments.
- Clicking any segment calls `buildMoveNavigationSteps(solutionMoves, fromCompleted, target)`:
  - Forward clicks (`to > from`) play the solution moves sequentially.
  - Backward clicks (`to < from`) play exact inverse moves (`invertMove`) in reverse order so the 9 cubies on each face visibly rotate backward step by step through the rotation engine.
  - Active speeds (`> 0`) track the live speed slider; clicking a segment while paused (`0.0×`) runs a finite visible turn (`0.30s` single-step / `0.14s` multi-step) and returns cleanly to paused/target state.

### 7.2 Camera Reset (`RESET CAM` / `R`)
- Clicking `RESET CAM` (`[data-testid="reset-camera-btn"]`) or pressing `R` (outside form inputs) smoothly interpolates camera position and `OrbitControls` target back to neutral POV (`[4.9, 3.6, 7.9]` looking at `[0, 0, 0]`) over `0.45s` using cubic ease-out (`1 - (1 - t)³`).
- Any manual pointer drag or wheel/pinch zoom cancels the reset animation immediately.

---

## 8. Metal Gear Solid Codec UI & Responsive Layout

- **Design Tokens (`src/index.css`)**: Deep black/green void (`#010603`, `#020a06`, `#04120a`), phosphor green (`#33ff77`), bright highlight (`#b6ffcc`), amber pause (`#ffb000`), red alert (`#ff3b3b`), `Share Tech Mono` typography, corner-bracketed `.codec-panel` / `.codec-corner` cards, and `pointer-events-none` CRT scanline/noise overlays.
- **Controls & State Machine (`src/lib/playbackState.ts`, `src/components/Controls.tsx`)**:
  - Strict button gating across `Ready`, `Shuffling`, `Scrambled`, `Calculating`, `Solving`, `Paused`, `Solved`, and `Error`.
  - Speed slider (`0`–`5`, `0.5` step) remains active at all times and supports keyboard, mouse, and touch operation.
- **Responsive Breakpoints**:
  - Desktop (`>=1024px`): 2-column grid (`1fr` 3D visualization + Move History on left; `370px`/`400px` Command Console, Speed Calibration, & Solving Telemetry on right).
  - Tablet (`768px`) & Mobile (`375px`): Single-column stacked layout with flex-separated HUD rows, compact mobile orientation readouts and `52×52` gimbal, horizontally scrollable Move History grid, and zero horizontal overflow.

---

## 9. Commands & Automated Test Suites

```bash
npm install          # Install dependencies
npm run dev          # Start Vite dev server (http://localhost:5173)
npm run typecheck    # TypeScript check (tsc --noEmit)
npm run lint         # Oxlint static analysis across all source/test files
npm run build        # Full tsc -b && vite build production bundle
npm test             # Run all 3 test suites:
                     #   test-solver.ts    (Stage 3 Kociemba solver & verifier)
                     #   test-animation.ts (Stage 4 engine, navigation, & zero-snap handoff)
                     #   test-speed.ts     (Stage 5 speed slider & pause/resume)
```
