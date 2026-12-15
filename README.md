# CODEC // RUBIK'S CUBE SIMULATION SYSTEM

An automated 3D Rubik's Cube simulator featuring a Metal Gear Solid Codec-inspired tactical radar interface, a Web Worker Kociemba Two-Phase solver, independent move verification, and live dynamic speed control (`0.0×` to `5.0×`) with genuine mid-rotation pause and resume.

## Features

- **Tactical Codec Interface**: Phosphor-green HUD (`#33ff77` on `#010603`), `Share Tech Mono` typography, corner brackets, subtle CRT scanlines, animated waveform footer, and SVG radar reticle framing the 3D visualization viewport.
- **Realistic 3D 3×3×3 Cube**: 27 individual cubies with rounded colored stickers (`RoundedBoxGeometry`) preserving the six authentic Rubik's Cube sticker colors (`White`, `Yellow`, `Green`, `Blue`, `Red`, `Orange`), dark plastic core, shadows, and independent `OrbitControls` camera orbiting/zooming.
- **Automated Shuffle System**: Generates random 20–25 move scrambles (`U, D, L, R, F, B` with clockwise, `'`, and `2` turns) and animates each face rotation around its exact pivot.
- **Kociemba Two-Phase Solver & Verifier**: Calculates solutions in a background module Web Worker using precomputed pruning tables (`coPrune`, `eoPrune`, `udPrune`, `cpPrune`, `epPrune`) and verifies every solution before playback.
- **Dynamic Speed Control & Genuine Pause/Resume**: Adjust playback speed live from `0.0×` to `5.0×` in `0.5` increments before or during solving without skipping, repeating, or resetting moves.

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
- **3D Rendering**: Three.js + React Three Fiber (`@react-three/fiber`) + Drei (`@react-three/drei`)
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

# Run all automated test suites (Stage 3 solver + Stage 4 playback + Stage 5 speed)
npm test
```

## Project Structure

```text
src/
├── App.tsx                         # Codec shell, worker orchestration, Shuffle/Solve/Pause handlers, elapsed timer
├── components/
│   ├── Header.tsx                  # Codec terminal header, status indicator, live clock, signal bars
│   ├── Controls.tsx                # Command Console, Speed Calibration slider, Solving Telemetry
│   ├── RubikCube.tsx               # Memoized R3F <Canvas>, <CubeScene> live-speed useFrame loop, MoveQueue
│   ├── Cubie.tsx                   # Memoized cubie with shared BoxGeometry/RoundedBoxGeometry & cached materials
│   └── codec/
│       ├── CodecFooter.tsx         # Telemetry status bar + animated phosphor waveform
│       ├── Overlays.tsx            # Subtle CRT scanline, noise, vignette, and glass overlays
│       └── primitives.tsx          # TacticalPanel, DataReadout, CodecProgressBar, TacticalRadarBackdrop, etc.
└── lib/
    ├── speedControl.ts             # Centralized speed constants, labels, and speed-to-duration table
    ├── rotationEngine.ts           # Zero-allocation per-frame controller supporting live speed & speed 0 freeze
    ├── playbackState.ts            # Status types (incl. Paused), button rules, and progress metrics
    ├── solutionPlayer.ts           # Sequential playback controller with speed-reactive delay & pause/resume
    ├── moveQueue.ts                # Generation-safe sequential MoveQueue
    ├── cube.ts / cubeMoves.ts / cubeState.ts / transformStore.ts / scrambleGenerator.ts
    └── solver/                     # Kociemba Two-Phase solver, validator, verifier, pruningTables, worker
```
