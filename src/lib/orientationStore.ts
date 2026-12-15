export interface AxisProjection {
  x: number;
  y: number;
  z: number;
}

export interface CubeOrientationSnapshot {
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

let currentOrientation: CubeOrientationSnapshot = {
  xDeg: -22.5,
  yDeg: 31.8,
  zDeg: 11.7,
  azimuthDeg: 31.8,
  elevationDeg: 22.1,
  axisX: { x: 0.85, y: 0, z: -0.53 },
  axisY: { x: 0.2, y: 0.93, z: 0.32 },
  axisZ: { x: 0.49, y: -0.38, z: 0.79 },
};

const listeners = new Set<OrientationListener>();

const ANGLE_EPS = 0.05;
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

export function updateCubeOrientation(next: CubeOrientationSnapshot): void {
  const unchanged =
    Math.abs(currentOrientation.xDeg - next.xDeg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.yDeg - next.yDeg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.zDeg - next.zDeg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.azimuthDeg - next.azimuthDeg) <= ANGLE_EPS &&
    Math.abs(currentOrientation.elevationDeg - next.elevationDeg) <= ANGLE_EPS &&
    !axisChanged(currentOrientation.axisX, next.axisX) &&
    !axisChanged(currentOrientation.axisY, next.axisY) &&
    !axisChanged(currentOrientation.axisZ, next.axisZ);

  if (unchanged) {
    return;
  }

  currentOrientation = {
    xDeg: next.xDeg,
    yDeg: next.yDeg,
    zDeg: next.zDeg,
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
