export function ScanlineOverlay() {
  return (
    <>
      <div className="codec-scanlines pointer-events-none fixed inset-0 z-[70]" aria-hidden />
      <div className="codec-scanlines-light pointer-events-none fixed inset-0 z-[71]" aria-hidden />
    </>
  );
}

export function CRTNoiseOverlay() {
  return (
    <>
      <div className="codec-noise pointer-events-none fixed inset-0 z-[72]" aria-hidden />
      <div className="codec-vignette pointer-events-none fixed inset-0 z-[73]" aria-hidden />
      <div className="codec-glass pointer-events-none fixed inset-0 z-[73]" aria-hidden />
    </>
  );
}
