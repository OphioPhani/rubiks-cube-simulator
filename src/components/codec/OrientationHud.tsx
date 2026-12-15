import { useEffect, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  subscribeCubeOrientation,
  type AxisProjection,
  type CubeOrientationSnapshot,
} from '../../lib/orientationStore';

function formatSignedAngle(deg: number): string {
  const rounded = Math.abs(deg) < 0.05 ? 0 : deg;
  const sign = rounded >= 0 ? '+' : '-';
  return `${sign}${Math.abs(rounded).toFixed(1).padStart(5, '0')}°`;
}

export function OrientationHud({
  active = false,
  onResetCamera,
}: {
  active?: boolean;
  onResetCamera?: () => void;
}) {
  const xReadoutRef = useRef<HTMLSpanElement>(null);
  const yReadoutRef = useRef<HTMLSpanElement>(null);
  const zReadoutRef = useRef<HTMLSpanElement>(null);
  const azmReadoutRef = useRef<HTMLSpanElement>(null);
  const elvReadoutRef = useRef<HTMLSpanElement>(null);

  const gimbalXLineRef = useRef<SVGLineElement>(null);
  const gimbalXNegLineRef = useRef<SVGLineElement>(null);
  const gimbalXDotRef = useRef<SVGCircleElement>(null);
  const gimbalXLabelRef = useRef<SVGTextElement>(null);

  const gimbalYLineRef = useRef<SVGLineElement>(null);
  const gimbalYNegLineRef = useRef<SVGLineElement>(null);
  const gimbalYDotRef = useRef<SVGCircleElement>(null);
  const gimbalYLabelRef = useRef<SVGTextElement>(null);

  const gimbalZLineRef = useRef<SVGLineElement>(null);
  const gimbalZNegLineRef = useRef<SVGLineElement>(null);
  const gimbalZDotRef = useRef<SVGCircleElement>(null);
  const gimbalZLabelRef = useRef<SVGTextElement>(null);

  useEffect(() => {
    const updateAxisReadout = (
      el: HTMLSpanElement | null,
      deg: number,
      isPositive: boolean
    ) => {
      if (!el) return;
      el.textContent = formatSignedAngle(deg);
      el.dataset.sign = isPositive ? 'positive' : 'negative';
      if (isPositive) {
        el.style.color = '#33ff77';
        el.classList.remove('phosphor-red');
        el.classList.add('phosphor-dim');
      } else {
        el.style.color = '#ef4444';
        el.classList.remove('phosphor-dim');
        el.classList.add('phosphor-red');
      }
    };

    const updateGimbalAxis = (
      line: SVGLineElement | null,
      negLine: SVGLineElement | null,
      dot: SVGCircleElement | null,
      label: SVGTextElement | null,
      axis: AxisProjection
    ) => {
      const cx = 44;
      const cy = 44;
      const radius = 26;
      const px = cx + axis.x * radius;
      const py = cy - axis.y * radius;
      const nx = cx - axis.x * (radius * 0.55);
      const ny = cy + axis.y * (radius * 0.55);
      const lx = cx + axis.x * (radius + 9);
      const ly = cy - axis.y * (radius + 9);
      const opacity = (0.45 + 0.55 * ((axis.z + 1) / 2)).toFixed(2);

      if (line) {
        line.setAttribute('x2', px.toFixed(1));
        line.setAttribute('y2', py.toFixed(1));
        line.setAttribute('opacity', opacity);
      }
      if (negLine) {
        negLine.setAttribute('x2', nx.toFixed(1));
        negLine.setAttribute('y2', ny.toFixed(1));
      }
      if (dot) {
        dot.setAttribute('cx', px.toFixed(1));
        dot.setAttribute('cy', py.toFixed(1));
        dot.setAttribute('opacity', opacity);
      }
      if (label) {
        label.setAttribute('x', lx.toFixed(1));
        label.setAttribute('y', ly.toFixed(1));
        label.setAttribute('opacity', opacity);
      }
    };

    const applyOrientation = (snap: Readonly<CubeOrientationSnapshot>) => {
      updateAxisReadout(xReadoutRef.current, snap.xDeg, snap.xPositive);
      updateAxisReadout(yReadoutRef.current, snap.yDeg, snap.yPositive);
      updateAxisReadout(zReadoutRef.current, snap.zDeg, snap.zPositive);

      if (azmReadoutRef.current) {
        azmReadoutRef.current.textContent = formatSignedAngle(snap.azimuthDeg);
      }
      if (elvReadoutRef.current) {
        elvReadoutRef.current.textContent = formatSignedAngle(snap.elevationDeg);
      }

      updateGimbalAxis(
        gimbalXLineRef.current,
        gimbalXNegLineRef.current,
        gimbalXDotRef.current,
        gimbalXLabelRef.current,
        snap.axisX
      );
      updateGimbalAxis(
        gimbalYLineRef.current,
        gimbalYNegLineRef.current,
        gimbalYDotRef.current,
        gimbalYLabelRef.current,
        snap.axisY
      );
      updateGimbalAxis(
        gimbalZLineRef.current,
        gimbalZNegLineRef.current,
        gimbalZDotRef.current,
        gimbalZLabelRef.current,
        snap.axisZ
      );
    };

    return subscribeCubeOrientation(applyOrientation);
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden">
      {/* Subtle tactical background grid */}
      <div
        className="absolute inset-0 opacity-25"
        aria-hidden
        style={{
          backgroundImage:
            'linear-gradient(rgba(51,255,119,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(51,255,119,0.14) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* Top HUD row: flex-separated so left & right panels never overlap on small mobile */}
      <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-2 sm:inset-x-2.5">
        {/* Top-left: Live X, Y, Z Euler orientation angles (Green >= 0°, Red < 0°) */}
        <div
          className="border border-codec-green/30 bg-black/75 px-2 py-1 backdrop-blur-[2px] sm:px-2.5 sm:py-1.5"
          data-testid="orientation-xyz"
        >
          <div className="flex items-center justify-between gap-2 text-[8px] tracking-[0.18em] text-codec-green/60 sm:gap-3 sm:text-[9px] sm:tracking-[0.2em]">
            <span className="sm:hidden">ORIENT // XYZ</span>
            <span className="hidden sm:inline">ORIENTATION // XYZ</span>
            <span className="hidden sm:inline tracking-[0.14em]">
              <span className="text-[#22c55e]">+POS</span>{' '}
              <span className="text-codec-green/40">/</span>{' '}
              <span className="text-[#ef4444]">-NEG</span>
            </span>
          </div>
          <div className="mt-0.5 flex flex-col gap-x-2.5 gap-y-0.5 text-[10px] tracking-[0.1em] tabular-nums sm:flex-row sm:flex-wrap sm:items-center sm:text-[11px] sm:tracking-[0.12em]">
            <span className="whitespace-nowrap">
              <span className="text-codec-green/60">X </span>
              <span
                ref={xReadoutRef}
                data-axis="X"
                data-sign="positive"
                className="phosphor-dim"
                style={{ color: '#33ff77' }}
              >
                +021.3°
              </span>
            </span>
            <span className="whitespace-nowrap">
              <span className="text-codec-green/60">Y </span>
              <span
                ref={yReadoutRef}
                data-axis="Y"
                data-sign="negative"
                className="phosphor-red"
                style={{ color: '#ef4444' }}
              >
                -031.8°
              </span>
            </span>
            <span className="whitespace-nowrap">
              <span className="text-codec-green/60">Z </span>
              <span
                ref={zReadoutRef}
                data-axis="Z"
                data-sign="positive"
                className="phosphor-dim"
                style={{ color: '#33ff77' }}
              >
                +014.3°
              </span>
            </span>
          </div>
        </div>

        {/* Top-right: Azimuth & Elevation telemetry + Neutral POV Reset */}
        <div className="flex flex-col items-end gap-1.5">
          <div
            className="border border-codec-green/25 bg-black/70 px-2 py-1 text-right sm:px-2.5 sm:py-1.5"
            data-testid="orientation-azm-elv"
          >
            <div className="text-[8px] tracking-[0.16em] text-codec-green/60 sm:text-[9px] sm:tracking-[0.2em]">
              <span className="sm:hidden">ORBIT // ZOOM</span>
              <span className="hidden sm:inline">ORBIT // ZOOM ENABLED</span>
            </div>
            <div className="mt-0.5 flex flex-col items-end gap-y-0.5 text-[10px] tracking-[0.1em] tabular-nums sm:flex-row sm:items-center sm:justify-end sm:gap-2 sm:text-[11px] sm:tracking-[0.12em]">
              <span className="whitespace-nowrap">
                <span className="text-codec-green/60">AZM </span>
                <span ref={azmReadoutRef} className="text-codec-bright">
                  +031.8°
                </span>
              </span>
              <span className="hidden text-codec-green/35 sm:inline">·</span>
              <span className="whitespace-nowrap">
                <span className="text-codec-green/60">ELV </span>
                <span ref={elvReadoutRef} className="text-codec-bright">
                  +022.1°
                </span>
              </span>
            </div>
          </div>

          {onResetCamera && (
            <button
              type="button"
              onClick={onResetCamera}
              data-testid="reset-camera-btn"
              title="Reset camera to neutral POV (R)"
              aria-label="Reset camera to neutral POV"
              className="codec-btn pointer-events-auto inline-flex items-center gap-1.5 whitespace-nowrap bg-black/80 px-2 py-1 text-[9px] tracking-[0.16em] sm:px-2.5 sm:text-[10px] sm:tracking-[0.18em]"
            >
              <RotateCcw className="h-3 w-3 shrink-0" />
              <span>RESET CAM</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-left: Live 3D XYZ Axis Gimbal */}
      <div className="absolute bottom-2 left-2 flex items-end gap-2 sm:left-2.5">
        <div className="border border-codec-green/30 bg-black/75 p-0.5 sm:p-1" data-testid="xyz-gimbal">
          <svg viewBox="0 0 88 88" className="h-[52px] w-[52px] sm:h-[78px] sm:w-[78px]">
            <circle
              cx="44"
              cy="44"
              r="34"
              fill="rgba(2,10,6,0.65)"
              stroke="rgba(51,255,119,0.22)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <line
              ref={gimbalXNegLineRef}
              x1="44"
              y1="44"
              x2="28"
              y2="44"
              stroke="rgba(59,130,246,0.3)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <line
              ref={gimbalYNegLineRef}
              x1="44"
              y1="44"
              x2="44"
              y2="60"
              stroke="rgba(239,68,68,0.3)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <line
              ref={gimbalZNegLineRef}
              x1="44"
              y1="44"
              x2="34"
              y2="34"
              stroke="rgba(34,197,94,0.3)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />

            <line
              ref={gimbalXLineRef}
              data-gimbal-axis="X"
              x1="44"
              y1="44"
              x2="70"
              y2="44"
              stroke="#3b82f6"
              strokeWidth="1.8"
            />
            <line
              ref={gimbalYLineRef}
              data-gimbal-axis="Y"
              x1="44"
              y1="44"
              x2="44"
              y2="18"
              stroke="#ef4444"
              strokeWidth="1.8"
            />
            <line
              ref={gimbalZLineRef}
              data-gimbal-axis="Z"
              x1="44"
              y1="44"
              x2="58"
              y2="58"
              stroke="#22c55e"
              strokeWidth="1.8"
            />

            <circle ref={gimbalXDotRef} cx="70" cy="44" r="2.5" fill="#60a5fa" />
            <circle ref={gimbalYDotRef} cx="44" cy="18" r="2.5" fill="#f87171" />
            <circle ref={gimbalZDotRef} cx="58" cy="58" r="2.5" fill="#33ff77" />

            <text
              ref={gimbalXLabelRef}
              x="79"
              y="47"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#60a5fa"
              fontSize="9"
              fontWeight="bold"
            >
              X
            </text>
            <text
              ref={gimbalYLabelRef}
              x="44"
              y="9"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#f87171"
              fontSize="9"
              fontWeight="bold"
            >
              Y
            </text>
            <text
              ref={gimbalZLabelRef}
              x="64"
              y="64"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#33ff77"
              fontSize="9"
              fontWeight="bold"
            >
              Z
            </text>
          </svg>
        </div>
        <div className="hidden pb-1 text-[9px] tracking-[0.2em] text-codec-green/45 xl:block">
          3D AXIS RINGS ACTIVE
          <br />
          TRK.MODE: KOCIEMBA-2P
        </div>
      </div>

      {/* Bottom-right lock status */}
      <div className="absolute bottom-2.5 right-2.5 text-[8px] tracking-[0.16em] text-codec-green/45 sm:right-3 sm:text-[9px] sm:tracking-[0.2em]">
        LOCK: {active ? 'ENGAGED' : 'STANDBY'}
      </div>
    </div>
  );
}
