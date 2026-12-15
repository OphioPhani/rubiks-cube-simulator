# 3D Rubik's Cube Simulator

An interactive, automated 3D Rubik's Cube simulator built with React, TypeScript, Three.js, React Three Fiber, and Tailwind CSS v4. Users can orbit and zoom the 3×3×3 cube freely, shuffle it via animated face rotations, and watch the built-in Kociemba Two-Phase solver automatically calculate, verify, and animate the solution step-by-step.

## Features

- **Realistic 3D 3×3×3 Cube**: 27 individual cubies with rounded stickers (`RoundedBoxGeometry`), dark plastic core/gaps, shadows, and independent `OrbitControls` camera orbiting/zooming.
- **Automated Shuffle System**: Generates valid 20–25 move scrambles (`U, D, L, R, F, B` with clockwise, counterclockwise `'`, and `2` turns) and animates each layer around its exact face pivot.
- **Kociemba Two-Phase Solver (Web Worker)**: Computes optimal/near-optimal solutions in a background module Web Worker using precomputed pruning tables (`coPrune`, `eoPrune`, `udPrune`, `cpPrune`, `epPrune`) with inline fallback.
- **Solution Verification & Playback**: Every generated solution is independently verified against the logical rotation engine before sequential animated playback, displaying live move counts, remaining moves, completion percentage, current move notation, and a visual progress bar.

## Tech Stack

- **Framework**: React 19 + Vite 8 + TypeScript 7
- **3D Rendering**: Three.js + React Three Fiber (`@react-three/fiber`) + Drei (`@react-three/drei`)
- **Styling & Icons**: Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide React

## Project Structure

```text
src/
├── App.tsx                       # Top-level state machine, worker orchestration, Shuffle/Solve handlers
├── components/
│   ├── Header.tsx                # Title, instructions, and live status badge
│   ├── Controls.tsx              # Shuffle/Solve buttons, progress bar, scramble/solution panels, speed slider
│   ├── RubikCube.tsx             # R3F <Canvas>, <CubeScene> animation loop, MoveQueue, imperative handle
│   └── Cubie.tsx                 # Individual 3D cubie mesh + shared sticker materials/geometry
└── lib/
    ├── cube.ts                   # Cube constants, colors, normals, face rotations, types
    ├── cubeMoves.ts              # Layer membership, rotation axes, move parsing/formatting/composition
    ├── cubeState.ts              # Immutable logical cube state transitions (applyMove, isSolved)
    ├── rotationEngine.ts         # Centralized ANIMATION_CONFIG and per-move quaternion controller
    ├── moveQueue.ts              # Generation-safe sequential async MoveQueue
    ├── playbackState.ts          # Status types, button enablement rules, PlaybackProgress calculation
    ├── solutionPlayer.ts         # Reusable sequential solution playback controller with cancellation
    ├── transformStore.ts         # Shared per-cubie transform map read inside useFrame
    ├── scrambleGenerator.ts      # Random scramble generator (no consecutive same-face moves)
    └── solver/
        ├── cubieModel.ts         # Corner/edge permutation & orientation coordinate model
        ├── pruningTables.ts      # Auto-generated Kociemba pruning tables
        ├── kociemba.ts           # Kociemba Two-Phase IDA* solver
        ├── cubeValidator.ts      # Parity, orientation, and sticker count validation
        ├── solutionVerifier.ts   # Independent logical move-sequence verifier
        └── solverWorker.ts       # Module Web Worker wrapper for solveCube()
```

## Commands

```bash
npm run dev        # Start Vite development server
npm run typecheck  # Run TypeScript type checking (tsc --noEmit)
npm run lint       # Run Oxlint checks
npm run build      # Typecheck project references + build production bundle
npm test           # Run Stage 3 solver tests + Stage 4 animation/playback tests
```
