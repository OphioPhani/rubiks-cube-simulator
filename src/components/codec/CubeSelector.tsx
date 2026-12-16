import masterPyraminxThumb from '../../assets/master-pyraminx-thumb.svg';
import mirrorCubeGoldThumb from '../../assets/mirror-cube-gold-thumb.svg';
import rubikCubeThumb from '../../assets/rubiks-cube-thumb.svg';
import {
  getMirrorColorOption,
  MIRROR_CUBE_COLORS,
  type CubeMode,
  type MirrorColorId,
} from '../../lib/mirrorCube';
import { TacticalPanel } from './primitives';

interface CubeSelectorProps {
  cubeMode: CubeMode;
  onSelectMode: (mode: CubeMode) => void;
  mirrorColor: MirrorColorId;
  onSelectMirrorColor: (color: MirrorColorId) => void;
}

export function CubeSelector({
  cubeMode,
  onSelectMode,
  mirrorColor,
  onSelectMirrorColor,
}: CubeSelectorProps) {
  const activeColor = getMirrorColorOption(mirrorColor);
  const isMirrorActive = cubeMode === 'mirror-gold';
  const isPyraminxActive = cubeMode === 'master-pyraminx';

  const panelMeta = isMirrorActive
    ? `MIRROR // ${activeColor.shortLabel}`
    : isPyraminxActive
      ? '4-LAYER // TETRA'
      : 'STD // 6-COLOR';

  const cubeOptions: Array<{
    mode: CubeMode;
    label: string;
    tag: string;
    imageSrc: string;
    imageAlt: string;
    testId: string;
  }> = [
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
      label: isMirrorActive
        ? `MIRROR (${activeColor.shortLabel})`
        : 'MIRROR CUBE (GOLD)',
      tag: isMirrorActive ? `GLOSS ${activeColor.shortLabel}` : 'GLOSS GOLD',
      imageSrc: mirrorCubeGoldThumb,
      imageAlt: 'Gloss Metallic Mirror Cube',
      testId: 'cube-selector-mirror-gold',
    },
    {
      mode: 'master-pyraminx',
      label: 'MASTER PYRAMINX',
      tag: '4-LAYER',
      imageSrc: masterPyraminxThumb,
      imageAlt: '4-layer tetrahedral Master Pyraminx',
      testId: 'cube-selector-master-pyraminx',
    },
  ];

  return (
    <TacticalPanel title="CUBE SELECTOR" meta={panelMeta}>
      <div
        className="grid grid-cols-3 gap-2"
        role="group"
        aria-label="Select 3D puzzle model"
      >
        {cubeOptions.map((opt) => {
          const isSelected = cubeMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              onClick={() => onSelectMode(opt.mode)}
              aria-pressed={isSelected}
              data-testid={opt.testId}
              className={`group relative flex cursor-pointer select-none flex-col items-center border p-1.5 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-codec-bright ${
                isSelected
                  ? 'border-codec-green bg-codec-green/15 text-codec-bright shadow-[0_0_12px_rgba(51,255,119,0.35),inset_0_0_18px_rgba(51,255,119,0.12)]'
                  : 'border-codec-green/30 bg-black/70 text-codec-green/75 hover:border-codec-green/80 hover:bg-codec-green/10 hover:text-codec-bright'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1 text-[7px] sm:text-[8px] tracking-[0.12em] uppercase">
                <span className="truncate opacity-65">{opt.tag}</span>
                {isSelected ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-codec-bright phosphor">
                    <span className="inline-block h-1.5 w-1.5 bg-codec-green shadow-[0_0_6px_rgba(51,255,119,0.9)]" />
                    ON
                  </span>
                ) : (
                  <span className="shrink-0 text-codec-green/40 group-hover:text-codec-green/80">
                    SEL
                  </span>
                )}
              </div>

              <div
                className="mt-1 flex h-[60px] w-full items-center justify-center border border-codec-green/20 bg-black/75 sm:h-[66px]"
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
                  className="h-[52px] w-[52px] object-contain transition-transform duration-150 group-hover:scale-105 sm:h-[58px] sm:w-[58px]"
                />
              </div>

              <span
                className={`mt-1 text-[9px] font-bold tracking-[0.08em] uppercase leading-tight ${
                  isSelected ? 'text-codec-bright phosphor' : ''
                }`}
              >
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>

      {isMirrorActive && (
        <div
          className="mt-2.5 border-t border-codec-green/25 pt-2.5"
          data-testid="mirror-color-selector"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-[9px] tracking-[0.18em] uppercase">
            <span className="text-codec-green/65">FINISH // METALLIC</span>
            <span className="truncate font-bold text-codec-bright phosphor">
              {activeColor.name}
            </span>
          </div>

          <div
            className="grid grid-cols-5 gap-1.5"
            role="group"
            aria-label="Mirror cube metallic color"
          >
            {MIRROR_CUBE_COLORS.map((colorOpt) => {
              const selected = mirrorColor === colorOpt.id;
              return (
                <button
                  key={colorOpt.id}
                  type="button"
                  onClick={() => onSelectMirrorColor(colorOpt.id)}
                  aria-pressed={selected}
                  aria-label={colorOpt.name}
                  title={colorOpt.name}
                  data-testid={`mirror-color-${colorOpt.id}`}
                  className={`flex cursor-pointer select-none flex-col items-center gap-1 border px-1 py-1 transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-codec-bright ${
                    selected
                      ? 'border-codec-green bg-codec-green/15 text-codec-bright shadow-[0_0_8px_rgba(51,255,119,0.4)]'
                      : 'border-codec-green/25 bg-black/75 text-codec-green/65 hover:border-codec-green/75 hover:bg-codec-green/10 hover:text-codec-bright'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="block h-3.5 w-full border border-black/80 shadow-[inset_0_1px_2px_rgba(255,255,255,0.45)]"
                    style={{
                      background: `linear-gradient(135deg, ${colorOpt.highlightHex} 0%, ${colorOpt.hex} 48%, ${colorOpt.shadeHex} 100%)`,
                    }}
                  />
                  <span className="max-w-full truncate text-[8px] font-bold tracking-[0.06em] uppercase leading-none">
                    {colorOpt.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </TacticalPanel>
  );
}
