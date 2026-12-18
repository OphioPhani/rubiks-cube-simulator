import { AuthorCredits } from './AuthorCredits';
import { WaveformDisplay } from './primitives';

export function CodecFooter({
  statusLine = 'UPLINK STABLE · SOLVER READY · NO PACKET LOSS',
  solverLabel = 'KOCIEMBA-2P',
  active = false,
}: {
  statusLine?: string;
  solverLabel?: string;
  active?: boolean;
}) {
  return (
    <footer className="border-t border-codec-green/30 bg-black/80">
      <div className="codec-divider" />
      <div className="mx-auto grid max-w-[1320px] grid-cols-[1fr_auto] items-center gap-3 px-3 py-2 sm:px-4 md:grid-cols-[270px_1fr_230px]">
        <div className="hidden text-[10px] leading-relaxed tracking-[0.2em] text-codec-green/55 md:block">
          SYS.BOOT: OK
          <br />
          <span data-testid="codec-footer-solver" className="whitespace-nowrap">
            SOLVER: {solverLabel}
          </span>
        </div>
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 text-[10px] tracking-[0.2em] text-codec-green/75">
            <span
              className={`inline-block h-[7px] w-[7px] bg-codec-green shadow-[0_0_8px_rgba(51,255,119,0.9)] ${
                active ? 'animate-signalpulse' : ''
              }`}
            />
            <span className="truncate">{statusLine}</span>
          </div>
          <WaveformDisplay seed={7} animated={active} className="h-[24px] opacity-90" />
        </div>
        <div className="text-right text-[10px] leading-relaxed tracking-[0.2em] text-codec-green/55">
          <span className="animate-blink">▮</span> CODEC LINK // 140.85 MHz
          <br />
          <span className="hidden md:inline">SOLVER-SYS // ACTIVE</span>
        </div>
      </div>
      <div className="codec-divider" />
      <AuthorCredits />
    </footer>
  );
}
