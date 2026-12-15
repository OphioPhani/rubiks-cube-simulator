import { useEffect, useRef } from 'react';
import {
  subscribeCubeOrientation,
  type AxisProjection,
  type CubeOrientationSnapshot,
} from '../../lib/orientationStore';

const AZIMUTH_TICKS = Array.from({ length: 36 }, (_, i) => {
  const deg = i * 10;
  const rad = ((deg - 90) * Math.PI) / 180;
  const rOuter = 228;
  const isCardinal = deg % 90 === 0;
  const isMajor = deg % 30 === 0;
  const rInner = isCardinal ? 212 : isMajor ? 218 : 223;
  return {
    x1: 250 + Math.cos(rad) * rOuter,
    y1: 250 + Math.sin(rad) * rOuter,
    x2: 250 + Math.cos(rad) * rInner,
    y2: 250 + Math.sin(rad) * rInner,
    isCardinal,
    isMajor,
  };
});

const ELEVATION_TICKS = [-60, -30, 0, 30, 60].map((deg) => {
  const rad = (-deg * Math.PI) / 180;
  const rOuter = 204;
  const rInner = deg === 0 ? 191 : 196;
  return {
    x1: 250 + Math.cos(rad) * rOuter,
    y1: 250 + Math.sin(rad) * rOuter,
    x2: 250 + Math.cos(rad) * rInner,
    y2: 250 + Math.sin(rad) * rInner,
    zero: deg === 0,
  };
});

function formatSignedAngle(deg: number): string {
  const rounded = Math.abs(deg) < 0.05 ? 0 : deg;
  const sign = rounded >= 0 ? '+' : '-';
  return `${sign}${Math.abs(rounded).toFixed(1).padStart(5, '0')}°`;
}

export function OrientationHud({ active = false }: { active?: boolean }) {
  const azimuthRingRef = useRef<SVGGElement>(null);
  const horizonEllipseRef = useRef<SVGEllipseElement>(null);
  const elevMarkerRef = useRef<SVGCircleElement>(null);

  const pipXGroupRef = useRef<SVGGElement>(null);
  const pipYGroupRef = useRef<SVGGElement>(null);
  const pipZGroupRef = useRef<SVGGElement>(null);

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
    const updatePip = (
      group: SVGGElement | null,
      axis: AxisProjection
    ) => {
      if (!group) return;
      const mag = Math.hypot(axis.x, axis.y);
      if (mag < 0.04) {
        group.setAttribute('opacity', '0.15');
        group.setAttribute('transform', 'translate(250, 250)');
        return;
      }
      const nx = axis.x / mag;
      const ny = -axis.y / mag;
      const px = 250 + nx * 184;
      const py = 250 + ny * 184;
      const depthOpacity = 0.35 + 0.65 * ((axis.z + 1) / 2);
      group.setAttribute('opacity', depthOpacity.toFixed(2));
      group.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)})`);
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
      const opacity = (0.35 + 0.65 * ((axis.z + 1) / 2)).toFixed(2);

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
      if (xReadoutRef.current) {
        xReadoutRef.current.textContent = formatSignedAngle(snap.xDeg);
      }
      if (yReadoutRef.current) {
        yReadoutRef.current.textContent = formatSignedAngle(snap.yDeg);
      }
      if (zReadoutRef.current) {
        zReadoutRef.current.textContent = formatSignedAngle(snap.zDeg);
      }
      if (azmReadoutRef.current) {
        azmReadoutRef.current.textContent = formatSignedAngle(snap.azimuthDeg);
      }
      if (elvReadoutRef.current) {
        elvReadoutRef.current.textContent = formatSignedAngle(snap.elevationDeg);
      }

      if (azimuthRingRef.current) {
        azimuthRingRef.current.setAttribute(
          'transform',
          `rotate(${(-snap.azimuthDeg).toFixed(2)} 250 250)`
        );
      }

      if (horizonEllipseRef.current) {
        const elevRad = (snap.elevationDeg * Math.PI) / 180;
        const ry = Math.max(8, Math.abs(Math.sin(elevRad)) * 184);
        horizonEllipseRef.current.setAttribute('ry', ry.toFixed(1));
        horizonEllipseRef.current.setAttribute(
          'transform',
          `rotate(${snap.zDeg.toFixed(2)} 250 250)`
        );
      }

      if (elevMarkerRef.current) {
        const clampedElv = Math.max(-75, Math.min(75, snap.elevationDeg));
        const rad = (-clampedElv * Math.PI) / 180;
        const mx = 250 + Math.cos(rad) * 204;
        const my = 250 + Math.sin(rad) * 204;
        elevMarkerRef.current.setAttribute('cx', mx.toFixed(1));
        elevMarkerRef.current.setAttribute('cy', my.toFixed(1));
      }

      updatePip(pipXGroupRef.current, snap.axisX);
      updatePip(pipYGroupRef.current, snap.axisY);
      updatePip(pipZGroupRef.current, snap.axisZ);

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
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden
    >
      {/* Subtle tactical background grid */}
      <div
        className="absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(rgba(51,255,119,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(51,255,119,0.14) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* Dynamic circular orientation gauge */}
      <svg
        viewBox="0 0 500 500"
        className="absolute left-1/2 top-1/2 h-[88%] w-[88%] max-h-[520px] max-w-[520px] -translate-x-1/2 -translate-y-1/2 opacity-75"
      >
        {/* Fixed outer boundary & top azimuth index */}
        <circle
          cx="250"
          cy="250"
          r="228"
          fill="none"
          stroke="rgba(51,255,119,0.16)"
          strokeWidth="1"
          strokeDasharray="3 5"
        />
        <polygon points="250,18 245,10 255,10" fill="#33ff77" opacity="0.85" />

        {/* Rotating Azimuth Ring */}
        <g ref={azimuthRingRef}>
          {AZIMUTH_TICKS.map((t, idx) => (
            <line
              key={idx}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={
                t.isCardinal
                  ? 'rgba(182,255,204,0.75)'
                  : t.isMajor
                    ? 'rgba(51,255,119,0.45)'
                    : 'rgba(51,255,119,0.2)'
              }
              strokeWidth={t.isCardinal ? 1.8 : 1}
            />
          ))}
          <text
            x="250"
            y="206"
            textAnchor="middle"
            fill="rgba(182,255,204,0.72)"
            fontSize="9"
            letterSpacing="1.5"
          >
            0°
          </text>
          <text
            x="456"
            y="253"
            textAnchor="middle"
            fill="rgba(51,255,119,0.62)"
            fontSize="9"
            letterSpacing="1"
          >
            +90°
          </text>
          <text
            x="250"
            y="456"
            textAnchor="middle"
            fill="rgba(51,255,119,0.62)"
            fontSize="9"
            letterSpacing="1"
          >
            ±180°
          </text>
          <text
            x="44"
            y="253"
            textAnchor="middle"
            fill="rgba(51,255,119,0.62)"
            fontSize="9"
            letterSpacing="1"
          >
            -90°
          </text>
        </g>

        {/* Orbit radius ring & dynamic tilted perspective horizon ellipse */}
        <circle
          cx="250"
          cy="250"
          r="184"
          fill="none"
          stroke="rgba(51,255,119,0.12)"
          strokeWidth="1"
        />
        <ellipse
          ref={horizonEllipseRef}
          cx="250"
          cy="250"
          rx="184"
          ry="68"
          fill="none"
          stroke="rgba(51,255,119,0.28)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* Right-side elevation arc (-75° to +75°) */}
        <path
          d="M 302.8 53.0 A 204 204 0 0 1 302.8 447.0"
          fill="none"
          stroke="rgba(51,255,119,0.22)"
          strokeWidth="1"
        />
        {ELEVATION_TICKS.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.zero ? 'rgba(182,255,204,0.7)' : 'rgba(51,255,119,0.4)'}
            strokeWidth={t.zero ? 1.6 : 1}
          />
        ))}
        <circle
          ref={elevMarkerRef}
          cx="454"
          cy="250"
          r="3.5"
          fill="#b6ffcc"
          stroke="#010603"
          strokeWidth="1"
        />

        {/* Live 3D-projected perimeter axis pips (+X, +Y, +Z) */}
        <g ref={pipXGroupRef} transform="translate(434, 250)">
          <circle r="8" fill="rgba(4,18,10,0.9)" stroke="#33ff77" strokeWidth="1.2" />
          <text
            y="3"
            textAnchor="middle"
            fill="#b6ffcc"
            fontSize="9"
            fontWeight="bold"
          >
            X
          </text>
        </g>
        <g ref={pipYGroupRef} transform="translate(250, 66)">
          <circle r="8" fill="rgba(4,18,10,0.9)" stroke="#33ff77" strokeWidth="1.2" />
          <text
            y="3"
            textAnchor="middle"
            fill="#b6ffcc"
            fontSize="9"
            fontWeight="bold"
          >
            Y
          </text>
        </g>
        <g ref={pipZGroupRef} transform="translate(380, 380)">
          <circle r="8" fill="rgba(4,18,10,0.9)" stroke="#33ff77" strokeWidth="1.2" />
          <text
            y="3"
            textAnchor="middle"
            fill="#b6ffcc"
            fontSize="9"
            fontWeight="bold"
          >
            Z
          </text>
        </g>
      </svg>

      {/* Top-left: Live X, Y, Z Euler orientation angles */}
      <div
        className="absolute left-2.5 top-2 border border-codec-green/30 bg-black/75 px-2 py-1.5 backdrop-blur-[2px]"
        data-testid="orientation-xyz"
      >
        <div className="text-[9px] tracking-[0.2em] text-codec-green/60">
          ORIENTATION // XYZ
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[11px] tracking-[0.12em] tabular-nums">
          <span>
            <span className="text-codec-green/60">X </span>
            <span ref={xReadoutRef} className="text-codec-bright phosphor-dim">
              -22.5°
            </span>
          </span>
          <span>
            <span className="text-codec-green/60">Y </span>
            <span ref={yReadoutRef} className="text-codec-bright phosphor-dim">
              +31.8°
            </span>
          </span>
          <span>
            <span className="text-codec-green/60">Z </span>
            <span ref={zReadoutRef} className="text-codec-bright phosphor-dim">
              +11.7°
            </span>
          </span>
        </div>
      </div>

      {/* Top-right: Azimuth & Elevation telemetry */}
      <div
        className="absolute right-2.5 top-2 border border-codec-green/25 bg-black/70 px-2 py-1.5 text-right"
        data-testid="orientation-azm-elv"
      >
        <div className="text-[9px] tracking-[0.2em] text-codec-green/60">
          ORBIT // ZOOM ENABLED
        </div>
        <div className="mt-0.5 flex items-center justify-end gap-2 text-[10px] sm:text-[11px] tracking-[0.12em] tabular-nums">
          <span>
            <span className="text-codec-green/60">AZM </span>
            <span ref={azmReadoutRef} className="text-codec-bright">
              +31.8°
            </span>
          </span>
          <span className="text-codec-green/35">·</span>
          <span>
            <span className="text-codec-green/60">ELV </span>
            <span ref={elvReadoutRef} className="text-codec-bright">
              +22.1°
            </span>
          </span>
        </div>
      </div>

      {/* Bottom-left: Live 3D XYZ Axis Gimbal */}
      <div className="absolute bottom-2 left-2.5 flex items-end gap-2">
        <div className="border border-codec-green/30 bg-black/75 p-1">
          <svg viewBox="0 0 88 88" className="h-[68px] w-[68px] sm:h-[78px] sm:w-[78px]">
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
              stroke="rgba(51,255,119,0.2)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <line
              ref={gimbalYNegLineRef}
              x1="44"
              y1="44"
              x2="44"
              y2="60"
              stroke="rgba(51,255,119,0.2)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <line
              ref={gimbalZNegLineRef}
              x1="44"
              y1="44"
              x2="34"
              y2="34"
              stroke="rgba(51,255,119,0.2)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />

            <line
              ref={gimbalXLineRef}
              x1="44"
              y1="44"
              x2="70"
              y2="44"
              stroke="#33ff77"
              strokeWidth="1.6"
            />
            <line
              ref={gimbalYLineRef}
              x1="44"
              y1="44"
              x2="44"
              y2="18"
              stroke="#33ff77"
              strokeWidth="1.6"
            />
            <line
              ref={gimbalZLineRef}
              x1="44"
              y1="44"
              x2="58"
              y2="58"
              stroke="#33ff77"
              strokeWidth="1.6"
            />

            <circle ref={gimbalXDotRef} cx="70" cy="44" r="2.5" fill="#b6ffcc" />
            <circle ref={gimbalYDotRef} cx="44" cy="18" r="2.5" fill="#b6ffcc" />
            <circle ref={gimbalZDotRef} cx="58" cy="58" r="2.5" fill="#b6ffcc" />

            <text
              ref={gimbalXLabelRef}
              x="79"
              y="47"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#b6ffcc"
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
              fill="#b6ffcc"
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
              fill="#b6ffcc"
              fontSize="9"
              fontWeight="bold"
            >
              Z
            </text>
          </svg>
        </div>
        <div className="hidden pb-1 text-[9px] tracking-[0.2em] text-codec-green/45 sm:block">
          XYZ AXIS GIMBAL
          <br />
          TRK.MODE: KOCIEMBA-2P
        </div>
      </div>

      {/* Bottom-right lock status */}
      <div className="absolute bottom-2.5 right-3 text-[9px] tracking-[0.2em] text-codec-green/45">
        LOCK: {active ? 'ENGAGED' : 'STANDBY'}
      </div>
    </div>
  );
}
