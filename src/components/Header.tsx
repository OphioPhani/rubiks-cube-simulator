import type { CubeAppStatus } from '../lib/playbackState';

interface HeaderProps {
  status: CubeAppStatus;
}

const STATUS_CONFIG: Record<CubeAppStatus, { color: string; label: string }> = {
  Ready: { color: 'bg-emerald-400', label: 'Ready' },
  Shuffling: { color: 'bg-amber-400 animate-pulse', label: 'Shuffling...' },
  Scrambled: { color: 'bg-rose-400', label: 'Scrambled' },
  Calculating: { color: 'bg-blue-400 animate-pulse', label: 'Calculating Solution...' },
  Solving: { color: 'bg-cyan-400 animate-pulse', label: 'Solving...' },
  Solved: { color: 'bg-emerald-500', label: 'Solved' },
  Error: { color: 'bg-rose-500', label: 'Error' },
};

export function Header({ status }: HeaderProps) {
  const { color, label } = STATUS_CONFIG[status];

  return (
    <div className="flex flex-col items-center gap-2.5 pointer-events-auto">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl sm:text-3xl md:text-5xl font-bold tracking-tight text-white text-center">
          3D Rubik&rsquo;s Cube Simulator
        </h1>
      </div>
      <p className="text-xs sm:text-sm md:text-base text-slate-300 max-w-[480px] text-center leading-relaxed">
        Shuffle the cube and watch it solve itself. Drag to orbit and scroll to zoom from any angle.
      </p>
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full shadow-[0_0_10px_rgba(0,0,0,0.4)] ${color}`} />
        <span
          className="text-xs font-medium text-slate-300 tracking-wider uppercase"
          data-testid="status-badge"
        >
          {label}
        </span>
      </div>
    </div>
  );
}
