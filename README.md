# CODEC // RUBIK'S CUBE SIMULATION SYSTEM

An automated 3D Rubik's Cube simulator featuring a Metal Gear Solid Codec-inspired tactical radar interface, a Web Worker Kociemba Two-Phase solver, independent move verification, animated move-history navigation, 3D X/Y/Z axis telemetry rings, and live dynamic speed control (`0.0×` to `5.0×`) with genuine mid-rotation pause and resume.

> **Full Architecture & Technical Reference**: See [DOCS.md](./DOCS.md) and [DOCS.pdf](./DOCS.pdf).

## Features

- **Tactical Codec Interface**: Phosphor-green HUD (`#33ff77` on `#010603`), `Share Tech Mono` typography, corner brackets, CRT scanline/noise overlays, live UTC/local clock, signal indicator, and animated waveform footer.
- **3D 3×3×3 Cube & Browser-Adaptive Renderer**: 27 individual cubies preserving the six authentic Rubik's Cube sticker colors (`White`, `Yellow`, `Green`, `Blue`, `Red`, `Orange`), atomic zero-flicker move-completion sync, automatic WebGL rendering when supported, and seamless HTML5 2D Software-3D fallback when WebGL is disabled.
- **3D X/Y/Z Axis Rings & Gimbal HUD**: Three orthogonal 3D rings rotating around the cube with positive-green / negative-red degree arcs, live X/Y/Z orientation readouts, fixed Blue (`X`) / Red (`Y`) / Green (`Z`) bottom-left gimbal, and smooth neutral-POV camera reset (`RESET CAM` button or `R` key).
- **Automated Scramble System**: Generates random 20–25 move scrambles (`U, D, L, R, F, B` with clockwise, `'`, and `2` turns) and animates each face rotation around its exact pivot.
- **Kociemba Two-Phase Solver & Verifier**: Calculates solutions in a background module Web Worker using precomputed pruning tables (`coPrune`, `eoPrune`, `udPrune`, `cpPrune`, `epPrune`) and verifies every solution before playback.
- **Dynamic Speed Control & Genuine Pause/Resume**: Adjust playback speed live from `0.0×` to `5.0×` in `0.5` increments before or during solving without skipping, repeating, or resetting moves.
- **Segmented Move History Bar**: Displays all `N` solution moves with live `completed` / `active` / `upcoming` states; clicking any segment (or `[ 0 / N ]`) animates forward or inverse face rotations step-by-step to that point.

## Speed Calibration Table

| Speed | Label | Move Duration (90°) | Inter-Move Delay | Behaviour |
|---|---|---|---|---|
| `0.0×` | Paused | `∞` | `∞` | Genuine pause — freezes exact face rotation angle & move queue |
| `0.5×` | Very Slow | `1.10s` | `260ms` | Extremely slow; clearly observe every individual move |
| `1.0×` | Slow (Default) | `0.60s` | `120ms` | Slow and comfortable default playback |
| `1.5×` | Steady | `0.42s` | `80ms` | Slightly faster |
| `2.0×` | Moderate | `0.30s` | `55ms` | Balanced moderate pace |
| `2.5×` | Medium-Fast | `0.22s` | `38ms` | Medium-fast playback |
| `3.0×` | Fast | `0.16s` | `25ms` | Fast playback |
| `3.5×` | Very Fast | `0.115s` | `15ms` | Very fast playback |
| `4.0×` | Extremely Fast | `0.080s` | `8ms` | Extremely fast playback |
| `4.5×` | Almost Instant | `0.052s` | `4ms` | Nearly instant transitions |
| `5.0×` | Maximum | `0.032s` | `0ms` | Maximum speed while executing every move accurately |

*(Double turns `U2`, `D2`, `L2`, `R2`, `F2`, `B2` apply a `1.3×` duration multiplier.)*

## Tech Stack

- **Framework**: React 19 + Vite 8 + TypeScript 7
- **3D Rendering**: Three.js + React Three Fiber (`@react-three/fiber`) + Drei (`@react-three/drei`) + HTML5 2D SW-3D fallback
- **Styling & Icons**: Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide React

## Installation & Usage

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Typecheck & lint
npm run typecheck
npm run lint

# Build production bundle
npm run build
npm run preview

# Run all automated test suites (Stage 3 solver + Stage 4 playback/navigation + Stage 5 speed)
npm test
```

## Project Structure

```text
public/
└── favicon.svg                     # 6-color isometric Rubik's Cube Codec icon
src/
├── App.tsx                         # Codec shell, worker orchestration, Shuffle/Solve/Pause/Nav handlers
├── components/
│   ├── Header.tsx                  # Codec terminal header, status indicator, live clock, signal bars
│   ├── Controls.tsx                # Command Console, Speed Calibration slider, Solving Telemetry
│   ├── RubikCube.tsx               # Memoized WebGL/SW-3D selector, <CubeScene>, camera reset, MoveQueue
│   ├── FallbackCubeCanvas.tsx      # Interactive HTML5 2D Software-3D renderer with orbit & 3D rings
│   ├── AxisRings3D.tsx             # Orthogonal 3D X/Y/Z axis rings & green/red angle arcs
│   ├── Cubie.tsx                   # Zero-re-render cubie with shared geometry/materials & imperative sync
│   └── codec/
│       ├── OrientationHud.tsx      # Live X/Y/Z angle HUD, AZM/ELV readout, RESET CAM, fixed-color gimbal
│       ├── MoveHistoryBar.tsx      # N-segment animated move history bar & [ 0 / N ] reset
│       ├── CodecFooter.tsx         # Telemetry status bar + animated phosphor waveform
│       ├── Overlays.tsx            # Subtle CRT scanline & noise overlays
│       └── primitives.tsx          # TacticalPanel, DataReadout, CodecProgressBar, WaveformDisplay, etc.
└── lib/
    ├── speedControl.ts             # Centralized speed constants, labels, and speed-to-duration table
    ├── rotationEngine.ts           # Zero-allocation per-frame controller supporting live speed & speed 0 freeze
    ├── transformStore.ts           # Atomic cubie transform + sticker orientation visual sync store
    ├── orientationStore.ts         # Singularity-free orientation snapshot with boundary hysteresis
    ├── moveNavigation.ts           # Forward/inverse navigation step builder & timing
    ├── playbackState.ts            # Status types (incl. Paused), button rules, and progress metrics
    ├── solutionPlayer.ts           # Sequential playback controller with speed-reactive delay & pause/resume
    ├── moveQueue.ts                # Generation-safe sequential MoveQueue
    ├── webglSupport.ts             # WebGL capability probe & resilient WebGLRenderer factory
    ├── cube.ts / cubeMoves.ts / cubeState.ts / scrambleGenerator.ts
    └── solver/                     # Kociemba Two-Phase solver, validator, verifier, pruningTables, worker
```
