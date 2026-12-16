import { useEffect, useRef, useState } from 'react';
import gearCubeThumb from '../../assets/gear-cube-thumb.svg';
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
  const isGearActive = cubeMode === 'gear-cube';

  const [isColorMenuOpen, setIsColorMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuOpen = isMirrorActive && isColorMenuOpen;

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        dropdownRef.current &&
        event.target instanceof Node &&
        !dropdownRef.current.contains(event.target)
      ) {
        setIsColorMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsColorMenuOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const panelMeta = isMirrorActive
    ? `MIRROR // ${activeColor.shortLabel}`
    : isPyraminxActive
      ? '4-LAYER // TETRA'
      : isGearActive
        ? 'INTERLOCK // GEAR'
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
    {
      mode: 'gear-cube',
      label: 'GEAR CUBE',
      tag: 'GEARED 3×3',
      imageSrc: gearCubeThumb,
      imageAlt: 'Interlocking Geared 3x3x3 Cube',
      testId: 'cube-selector-gear-cube',
    },
  ];

  return (
    <TacticalPanel title="CUBE SELECTOR" meta={panelMeta} className={menuOpen ? 'z-30' : ''}>
      <div
        className="grid grid-cols-2 gap-2"
        role="group"
        aria-label="Select 3D puzzle model"
      >
        {cubeOptions.map((opt) => {
          const isSelected = cubeMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              onClick={() => {
                setIsColorMenuOpen(false);
                onSelectMode(opt.mode);
              }}
              aria-pressed={isSelected}
              data-testid={opt.testId}
              className={`group relative flex cursor-pointer select-none flex-col items-center border p-1.5 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-codec-bright ${
                isSelected
                  ? 'border-codec-green bg-codec-green/15 text-codec-bright shadow-[0_0_12px_rgba(51,255,119,0.35),inset_0_0_18px_rgba(51,255,119,0.12)]'
                  : 'border-codec-green/30 bg-black/70 text-codec-green/75 hover:border-codec-green/80 hover:bg-codec-green/10 hover:text-codec-bright'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1 text-[8px] tracking-[0.14em] uppercase">
                <span className="truncate opacity-65">{opt.tag}</span>
                {isSelected ? (
                  <span className="inline-flex shrink-0 items-center gap-1 font-bold text-codec-bright phosphor">
                    <span className="inline-block h-1.5 w-1.5 bg-codec-green shadow-[0_0_6px_rgba(51,255,119,0.9)]" />
                    ACTIVE
                  </span>
                ) : (
                  <span className="shrink-0 text-codec-green/40 group-hover:text-codec-green/80">
                    SELECT
                  </span>
                )}
              </div>

              <div
                className="mt-1 flex h-[50px] w-full items-center justify-center border border-codec-green/20 bg-black/75 sm:h-[56px]"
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
                  className="h-[44px] w-[44px] object-contain transition-transform duration-150 group-hover:scale-105 sm:h-[50px] sm:w-[50px]"
                />
              </div>

              <span
                className={`mt-1 text-[9px] sm:text-[10px] font-bold tracking-[0.1em] uppercase leading-tight ${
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
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[9px] tracking-[0.18em] uppercase">
            <span className="text-codec-green/65">FINISH // METALLIC</span>
            <span className="truncate font-bold text-codec-bright phosphor">
              10 FINISHES
            </span>
          </div>

          <div ref={dropdownRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setIsColorMenuOpen((open) => !open)}
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              aria-controls="mirror-color-listbox"
              aria-label={`Metallic finish: ${activeColor.name}`}
              data-testid="mirror-color-dropdown-trigger"
              className={`flex w-full cursor-pointer select-none items-center gap-2.5 border px-2.5 py-1.5 transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-codec-bright ${
                menuOpen
                  ? 'border-codec-green bg-codec-green/15 text-codec-bright shadow-[0_0_10px_rgba(51,255,119,0.35)]'
                  : 'border-codec-green/45 bg-black/80 text-codec-bright hover:border-codec-green/85 hover:bg-codec-green/10'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-3.5 w-6 shrink-0 border border-black/80 shadow-[inset_0_1px_2px_rgba(255,255,255,0.45)]"
                style={{
                  background: `linear-gradient(135deg, ${activeColor.highlightHex} 0%, ${activeColor.hex} 48%, ${activeColor.shadeHex} 100%)`,
                }}
              />
              <span className="min-w-0 flex-1 truncate text-left text-[10px] font-bold tracking-[0.14em] uppercase phosphor">
                {activeColor.name}
              </span>
              <svg
                aria-hidden="true"
                viewBox="0 0 12 8"
                fill="none"
                className={`h-2.5 w-3 shrink-0 transition-transform duration-150 ${
                  menuOpen ? 'rotate-180 text-codec-bright' : 'text-codec-green/80'
                }`}
              >
                <path
                  d="M1.5 1.5L6 6.5L10.5 1.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="square"
                />
              </svg>
            </button>

            {menuOpen && (
              <div
                id="mirror-color-listbox"
                role="listbox"
                aria-label="Mirror cube metallic color"
                data-testid="mirror-color-dropdown-menu"
                className="absolute left-0 right-0 top-full z-40 mt-1 max-h-60 overflow-y-auto border border-codec-green/70 bg-[#030e07]/98 p-1 shadow-[0_10px_28px_rgba(0,0,0,0.92),0_0_16px_rgba(51,255,119,0.28)]"
              >
                {MIRROR_CUBE_COLORS.map((colorOpt) => {
                  const selected = mirrorColor === colorOpt.id;
                  return (
                    <button
                      key={colorOpt.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-testid={`mirror-color-${colorOpt.id}`}
                      onClick={() => {
                        onSelectMirrorColor(colorOpt.id);
                        setIsColorMenuOpen(false);
                      }}
                      className={`flex w-full cursor-pointer select-none items-center gap-2.5 border px-2 py-1.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-codec-bright ${
                        selected
                          ? 'border-codec-green bg-codec-green/15 text-codec-bright shadow-[inset_0_0_10px_rgba(51,255,119,0.16)]'
                          : 'border-transparent text-codec-green/80 hover:border-codec-green/45 hover:bg-codec-green/10 hover:text-codec-bright'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-6 shrink-0 border border-black/80 shadow-[inset_0_1px_2px_rgba(255,255,255,0.45)]"
                        style={{
                          background: `linear-gradient(135deg, ${colorOpt.highlightHex} 0%, ${colorOpt.hex} 48%, ${colorOpt.shadeHex} 100%)`,
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate text-[10px] font-bold tracking-[0.12em] uppercase">
                        {colorOpt.name}
                      </span>
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 bg-codec-green shadow-[0_0_6px_rgba(51,255,119,0.9)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </TacticalPanel>
  );
}
