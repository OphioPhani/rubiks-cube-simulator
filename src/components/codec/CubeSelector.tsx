import mirrorCubeGoldThumb from '../../assets/mirror-cube-gold-thumb.svg';
import rubikCubeThumb from '../../assets/rubiks-cube-thumb.svg';
import type { CubeMode } from '../../lib/mirrorCube';
import { TacticalPanel } from './primitives';

interface CubeSelectorProps {
  cubeMode: CubeMode;
  onSelectMode: (mode: CubeMode) => void;
}

interface CubeOption {
  mode: CubeMode;
  label: string;
  tag: string;
  imageSrc: string;
  imageAlt: string;
  testId: string;
}

const CUBE_OPTIONS: readonly CubeOption[] = [
  {
    mode: 'rubik',
    label: "RUBIK'S CUBE",
    tag: '3×3×3 STD',
    imageSrc: rubikCubeThumb,
    imageAlt: "Standard 3x3x3 6-color Rubik's Cube",
    testId: 'cube-selector-rubik',
  },
  {
    mode: 'mirror-gold',
    label: 'MIRROR CUBE (GOLD)',
    tag: 'GLOSS GOLD',
    imageSrc: mirrorCubeGoldThumb,
    imageAlt: 'Gloss Gold Mirror Cube',
    testId: 'cube-selector-mirror-gold',
  },
];

export function CubeSelector({ cubeMode, onSelectMode }: CubeSelectorProps) {
  return (
    <TacticalPanel
      title="CUBE SELECTOR"
      meta={cubeMode === 'rubik' ? 'STD // 6-COLOR' : 'GOLD // MIRROR'}
    >
      <div
        className="grid grid-cols-2 gap-2.5"
        role="group"
        aria-label="Select 3D cube model"
      >
        {CUBE_OPTIONS.map((opt) => {
          const isSelected = cubeMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              onClick={() => onSelectMode(opt.mode)}
              aria-pressed={isSelected}
              data-testid={opt.testId}
              className={`group relative flex cursor-pointer select-none flex-col items-center border p-2 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-codec-bright ${
                isSelected
                  ? 'border-codec-green bg-codec-green/15 text-codec-bright shadow-[0_0_12px_rgba(51,255,119,0.35),inset_0_0_18px_rgba(51,255,119,0.12)]'
                  : 'border-codec-green/30 bg-black/70 text-codec-green/75 hover:border-codec-green/80 hover:bg-codec-green/10 hover:text-codec-bright'
              }`}
            >
              <div className="flex w-full items-center justify-between text-[8px] tracking-[0.16em] uppercase">
                <span className="opacity-65">{opt.tag}</span>
                {isSelected ? (
                  <span className="inline-flex items-center gap-1 font-bold text-codec-bright phosphor">
                    <span className="inline-block h-1.5 w-1.5 bg-codec-green shadow-[0_0_6px_rgba(51,255,119,0.9)]" />
                    ACTIVE
                  </span>
                ) : (
                  <span className="text-codec-green/40 group-hover:text-codec-green/80">
                    SELECT
                  </span>
                )}
              </div>

              <div
                className="mt-1.5 flex h-[68px] w-full items-center justify-center border border-codec-green/20 bg-black/75 sm:h-[74px]"
                style={{
                  backgroundImage:
                    'linear-gradient(rgba(51,255,119,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(51,255,119,0.06) 1px, transparent 1px)',
                  backgroundSize: '14px 14px',
                }}
              >
                <img
                  src={opt.imageSrc}
                  alt={opt.imageAlt}
                  draggable={false}
                  className="h-[58px] w-[58px] object-contain transition-transform duration-150 group-hover:scale-105 sm:h-[64px] sm:w-[64px]"
                />
              </div>

              <span
                className={`mt-1.5 text-[10px] font-bold tracking-[0.12em] uppercase leading-tight ${
                  isSelected ? 'text-codec-bright phosphor' : ''
                }`}
              >
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>
    </TacticalPanel>
  );
}
