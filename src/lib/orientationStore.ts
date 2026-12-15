export interface AxisProjection {
  x: number;
  y: number;
  z: number;
}

export interface CubeOrientationSnapshot {
  xDeg: number;
  yDeg: number;
  zDeg: number;
  xPositive: boolean;
  yPositive: boolean;
  zPositive: boolean;
  azimuthDeg: number;
  elevationDeg: number;
  axisX: AxisProjection;
  axisY: AxisProjection;
  axisZ: AxisProjection;
}

export interface RawCubeOrientationInput {
  xDeg: number;
  yDeg: number;
  zDeg: number;
  azimuthDeg: number;
  elevationDeg: number;
  axisX: AxisProjection;
  axisY: AxisProjection;
  axisZ: AxisProjection;
}

export type OrientationListener = (
  snapshot: Readonly<CubeOrientationSnapshot>
) => void;

const ZERO_DEADBAND_DEG = 0.75;
const ZERO_HYSTERESIS_DEG = 1.2;
const WRAP_HYSTERESIS_DEG = 178.0;

function wrapSigned180(rawDeg: number): number {
  let d = ((rawDeg + 180) % 360 + 360) % 360 - 180;
  if (d === -180 && rawDeg > 0) d = 180;
  return d;
}

function stabilizeAxisAngle(
  rawDeg: number,
  prevPositive: boolean
): { deg: number; positive: boolean } {
  const deg = wrapSigned180(rawDeg);
  const absDeg = Math.abs(deg);

  if (absDeg < ZERO_DEADBAND_DEG) {
    return { deg: 0, positive: true };
  }

  if (absDeg < ZERO_HYSTERESIS_DEG) {
    return { deg: prevPositive ? absDeg : -absDeg, positive: prevPositive };
  }

  if (absDeg > WRAP_HYSTERESIS_DEG) {
    return { deg: prevPositive ? absDeg : -absDeg, positive: prevPositive };
  }

  return { deg, positive: deg >= 0 };
}

let currentOrientation: CubeOrientationSnapshot = {
  xDeg: 21.3,
  yDeg: -31.8,
  zDeg: 14.3,
  xPositive: true,
  yPositive: false,
  zPositive: true,
  azimuthDeg: 31.8,
  elevationDeg: 21.3,
  axisX: { x: 0.85, y: 0.25, z: -0.46 },
  axisY: { x: 0, y: 0.93, z: 0.36 },
  axisZ: { x: 0.53, y: -0.29, z: 0.8 },
};

const listeners = new Set<OrientationListener>();

const ANGLE_EPS = 0.08;
const AXIS_EPS = 0.002;

function axisChanged(a: AxisProjection, b: AxisProjection): boolean {
  return (
    Math.abs(a.x - b.x) > AXIS_EPS ||
    Math.abs(a.y - b.y) > AXIS_EPS ||
    Math.abs(a.z - b.z) > AXIS_EPS
  );
}

export function getCubeOrientation(): Readonly<CubeOrientationSnapshot> {
  return currentOrientation;
}

export function updateCubeOrientation(next: RawCubeOrientationInput): void {
  const sx = stabilizeAxisAngle(next.xDeg, currentOrientation.xPositive);
  const sy = stabilizeAxisAngle(next.yDeg, currentOrientation.yPositive);
  const sz = stabilizeAxisAngle(next.zDeg, currentOrientation.zPositive);

  const unchanged =
    Math.abs(currentOrientation.xDeg - sx.deg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.yDeg - sy.deg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.zDeg - sz.deg) <= ANGLE_EPS &&
    currentOrientation.xPositive === sx.positive &&
    currentOrientation.yPositive === sy.positive &&
    currentOrientation.zPositive === sz.positive &&
    Math.abs(currentOrientation.azimuthDeg - next.azimuthDeg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.elevationDeg - next.elevationDeg) <= ANGLE_EPS &&
    !axisChanged(currentOrientation.axisX, next.axisX) &&
    !axisChanged(currentOrientation.axisY, next.axisY) &&
    !axisChanged(currentOrientation.axisZ, next.axisZ);

  if (unchanged) {
    return;
  }

  currentOrientation = {
    xDeg: sx.deg,
    yDeg: sy.deg,
    zDeg: sz.deg,
    xPositive: sx.positive,
    yPositive: sy.positive,
    zPositive: sz.positive,
    azimuthDeg: next.azimuthDeg,
    elevationDeg: next.elevationDeg,
    axisX: { ...next.axisX },
    axisY: { ...next.axisY },
    axisZ: { ...next.axisZ },
  };

  for (const listener of listeners) {
    listener(currentOrientation);
  }
}

export function subscribeCubeOrientation(
  listener: OrientationListener
): () => void {
  listeners.add(listener);
  listener(currentOrientation);
  return () => {
    listeners.delete(listener);
  };
}
