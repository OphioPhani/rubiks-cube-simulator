import { useEffect, useState, type ReactNode } from 'react';

/* ---------------- TacticalPanel ---------------- */
export function TacticalPanel({
  title,
  meta,
  children,
  className = '',
  deep = false,
}: {
  title?: string;
  meta?: string;
  children: ReactNode;
  className?: string;
  deep?: boolean;
}) {
  return (
    <section className={`${deep ? 'codec-panel-deep' : 'codec-panel'} codec-corner ${className}`}>
      {(title || meta) && (
        <header className="flex items-center justify-between gap-2 border-b border-codec-green/25 px-3 py-1.5">
          {title && <span className="codec-label !text-codec-green/90">▚ {title}</span>}
          {meta && (
            <span className="truncate text-[10px] tracking-[0.18em] text-codec-green/50">
              {meta}
            </span>
          )}
        </header>
      )}
      <div className="p-3">{children}</div>
    </section>
  );
}

/* ---------------- SignalIndicator ---------------- */
export function SignalIndicator({
  level = 5,
  className = '',
}: {
  level?: number;
  className?: string;
}) {
  return (
    <div className={`flex items-end gap-[3px] ${className}`} aria-label={`signal ${level}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`w-[5px] ${
            i <= level
              ? 'bg-codec-green shadow-[0_0_6px_rgba(51,255,119,0.8)]'
              : 'bg-codec-green/15'
          }`}
          style={{ height: `${5 + i * 3}px` }}
        />
      ))}
    </div>
  );
}

/* ---------------- StatusIndicator ---------------- */
export function StatusIndicator({
  tone = 'ok',
  text,
  blink = false,
}: {
  tone?: 'ok' | 'warn' | 'bad' | 'idle';
  text: string;
  blink?: boolean;
}) {
  const color =
    tone === 'ok'
      ? 'bg-codec-green shadow-[0_0_8px_rgba(51,255,119,0.9)]'
      : tone === 'warn'
        ? 'bg-codec-amber shadow-[0_0_8px_rgba(255,176,0,0.9)]'
        : tone === 'bad'
          ? 'bg-codec-red shadow-[0_0_8px_rgba(255,59,59,0.9)]'
          : 'bg-codec-green/45';
  const txt =
    tone === 'warn'
      ? 'text-codec-amber'
      : tone === 'bad'
        ? 'text-[#ff8080]'
        : 'text-codec-green';

  return (
    <span
      className={`inline-flex items-center gap-2 text-[11px] tracking-[0.2em] uppercase ${txt}`}
      data-testid="status-badge"
    >
      <span
        className={`inline-block h-[7px] w-[7px] ${color} ${
          blink ? 'animate-signalpulse' : ''
        }`}
      />
      {text}
    </span>
  );
}

/* ---------------- DataReadout ---------------- */
export function DataReadout({
  label,
  value,
  sub,
  size = 'md',
  tone = 'green',
  className = '',
}: {
  label: string;
  value: string;
  sub?: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'green' | 'amber' | 'red' | 'dim';
  className?: string;
}) {
  const sizes = { sm: 'text-xl', md: 'text-3xl', lg: 'text-4xl' };
  const tones = {
    green: 'text-codec-bright phosphor',
    amber: 'text-codec-amber phosphor-amber',
    red: 'text-[#ff8080] phosphor-red',
    dim: 'text-codec-green/70',
  };

  return (
    <div className={className}>
      <div className="codec-label mb-1">{label}</div>
      <div className={`${sizes[size]} leading-none tabular-nums ${tones[tone]}`}>
        {value}
      </div>
      {sub && (
        <div className="mt-1 text-[10px] tracking-[0.18em] text-codec-green/60">
          {sub}
        </div>
      )}
    </div>
  );
}

/* ---------------- WaveformDisplay ---------------- */
function wavePath(seed: number, w = 300, h = 34): string {
  const pts: string[] = [];
  for (let x = 0; x <= w; x += 4) {
    const y =
      h / 2 +
      Math.sin((x + seed * 37) * 0.09) *
        (h / 3.2) *
        Math.sin((x + seed * 11) * 0.021) +
      Math.sin(x * 0.55 + seed) * 1.6;
    pts.push(`${x === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

export function WaveformDisplay({
  seed = 3,
  className = '',
  animated = true,
}: {
  seed?: number;
  className?: string;
  animated?: boolean;
}) {
  const [tick, setTick] = useState(0);
  const reduceMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shouldAnimate = animated && !reduceMotion;

  useEffect(() => {
    if (!shouldAnimate) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 420);
    return () => window.clearInterval(id);
  }, [shouldAnimate]);

  const s = seed + (shouldAnimate ? tick * 0.6 : 0);

  return (
    <svg
      viewBox="0 0 300 34"
      className={`w-full ${className}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <line
        x1="0"
        y1="17"
        x2="300"
        y2="17"
        stroke="rgba(51,255,119,0.18)"
        strokeWidth="1"
      />
      <path
        d={wavePath(s)}
        fill="none"
        stroke="rgba(51,255,119,0.35)"
        strokeWidth="1"
      />
      <path
        d={wavePath(s + 5)}
        fill="none"
        stroke="#33ff77"
        strokeWidth="1.4"
        opacity="0.9"
      />
    </svg>
  );
}

/* ---------------- CodecProgressBar ---------------- */
export function CodecProgressBar({
  percent,
  tone = 'green',
  className = '',
}: {
  percent: number;
  tone?: 'green' | 'amber' | 'red';
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, percent));
  const fill =
    tone === 'amber'
      ? 'repeating-linear-gradient(90deg, rgba(255,176,0,0.92) 0 6px, rgba(255,176,0,0.38) 6px 8px)'
      : tone === 'red'
        ? 'repeating-linear-gradient(90deg, rgba(255,59,59,0.92) 0 6px, rgba(255,59,59,0.38) 6px 8px)'
        : 'repeating-linear-gradient(90deg, rgba(51,255,119,0.92) 0 6px, rgba(51,255,119,0.38) 6px 8px)';

  return (
    <div
      className={`relative h-[12px] border border-codec-green/40 bg-black/75 ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="absolute inset-y-0 left-0 transition-all duration-150"
        style={{
          width: `${clamped}%`,
          background: fill,
          boxShadow:
            tone === 'amber'
              ? '0 0 10px rgba(255,176,0,0.45)'
              : '0 0 10px rgba(51,255,119,0.4)',
        }}
      />
    </div>
  );
}

/* ---------------- CodecButton ---------------- */
export function CodecButton({
  children,
  onClick,
  variant = 'ghost',
  className = '',
  type = 'button',
  disabled = false,
  ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'ghost' | 'solid' | 'danger';
  className?: string;
  type?: 'button' | 'submit';
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const v =
    variant === 'solid'
      ? 'codec-btn codec-btn-solid'
      : variant === 'danger'
        ? 'codec-btn !border-codec-red/70 !text-[#ff9090] hover:!bg-codec-red hover:!text-black'
        : 'codec-btn';

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={`${v} inline-flex items-center justify-center gap-2 px-4 py-2 text-[12px] font-normal ${className}`}
    >
      {children}
    </button>
  );
}

/* ---------------- AlertMessage ---------------- */
export function AlertMessage({
  lines,
  tone = 'ok',
  title,
  className = '',
}: {
  lines: string[];
  tone?: 'ok' | 'warn' | 'bad';
  title?: string;
  className?: string;
}) {
  const border =
    tone === 'ok'
      ? 'border-codec-green/45'
      : tone === 'warn'
        ? 'border-codec-amber/60'
        : 'border-codec-red/60';
  const head =
    tone === 'ok'
      ? 'text-codec-green'
      : tone === 'warn'
        ? 'text-codec-amber'
        : 'text-[#ff8080]';

  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={`border bg-black/65 px-3 py-2 ${border} ${className}`}
    >
      {title && <div className={`codec-label mb-1 ${head}`}>◈ {title}</div>}
      {lines.map((l, i) => (
        <div key={i} className={`text-[11px] tracking-[0.08em] ${head}`}>
          <span className="mr-2 opacity-60">&gt;</span>
          {l}
        </div>
      ))}
    </div>
  );
}
