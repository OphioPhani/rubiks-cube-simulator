import { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import type { CubeAppStatus } from '../lib/playbackState';
import { SignalIndicator, StatusIndicator } from './codec/primitives';

interface HeaderProps {
  status: CubeAppStatus;
}

const STATUS_CONFIG: Record<
  CubeAppStatus,
  { tone: 'ok' | 'warn' | 'bad' | 'idle'; label: string; blink: boolean; signal: number }
> = {
  Ready: { tone: 'ok', label: 'READY // STANDBY', blink: false, signal: 5 },
  Shuffling: { tone: 'warn', label: 'SHUFFLING MATRIX...', blink: true, signal: 4 },
  Scrambled: { tone: 'warn', label: 'SCRAMBLED // ARMED', blink: false, signal: 5 },
  Calculating: { tone: 'ok', label: 'CALCULATING SOLUTION...', blink: true, signal: 5 },
  Solving: { tone: 'ok', label: 'SOLVING SEQUENCE...', blink: true, signal: 5 },
  Paused: { tone: 'warn', label: 'PAUSED // HOLD', blink: true, signal: 3 },
  Solved: { tone: 'ok', label: 'SOLVED // VERIFIED', blink: false, signal: 5 },
  Error: { tone: 'bad', label: 'ERROR // FAULT', blink: true, signal: 1 },
};

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function Header({ status }: HeaderProps) {
  const now = useClock();
  const time = now.toLocaleTimeString('en-GB');
  const { tone, label, blink, signal } = STATUS_CONFIG[status];

  return (
    <header className="border-b border-codec-green/30 bg-black/75">
      <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2 sm:px-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-codec-green/60 bg-codec-green/10">
            <Radio size={16} className="text-codec-green" />
          </span>
          <div>
            <h1 className="text-sm sm:text-base font-bold tracking-[0.18em] text-codec-bright phosphor leading-tight">
              RUBIK&rsquo;S CUBE SIMULATION SYSTEM
            </h1>
            <p className="text-[9px] sm:text-[10px] tracking-[0.24em] text-codec-green/60 uppercase">
              CODEC // AUTOMATED 3×3×3 TACTICAL SOLVER TERMINAL
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tracking-[0.18em]">
          <StatusIndicator tone={tone} text={label} blink={blink} />
          <span className="hidden text-codec-green/75 md:inline tabular-nums">
            UTC+LOC · {time}
          </span>
          <SignalIndicator level={signal} className="hidden sm:flex" />
        </div>
      </div>

      <div className="codec-divider" />

      <div className="mx-auto flex max-w-[1320px] items-center justify-between px-3 py-[3px] text-[9px] tracking-[0.24em] text-codec-green/45 sm:px-4">
        <span>FREQ 140.85 MHz · CH-SECURE · KOCIEMBA-2P</span>
        <span className="hidden sm:inline">3×3×3 MATRIX · DRAG TO ORBIT · SCROLL TO ZOOM</span>
        <span className="animate-blink">▮ REC</span>
      </div>
    </header>
  );
}
