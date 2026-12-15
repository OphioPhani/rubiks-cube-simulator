import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  SpriteMaterial,
  TorusGeometry,
} from 'three';
import { getCubeOrientation } from '../lib/orientationStore';

type AxisKey = 'X' | 'Y' | 'Z';

interface RingSpec {
  axis: AxisKey;
  radius: number;
  rotation: [number, number, number];
  labelPos: [number, number, number];
  stemStart: [number, number, number];
  stemEnd: [number, number, number];
}

const RING_SPECS: RingSpec[] = [
  {
    axis: 'X',
    radius: 2.72,
    rotation: [0, Math.PI / 2, 0],
    labelPos: [3.24, 0, 0],
    stemStart: [2.81, 0, 0],
    stemEnd: [3.08, 0, 0],
  },
  {
    axis: 'Y',
    radius: 2.82,
    rotation: [-Math.PI / 2, 0, 0],
    labelPos: [0, 3.24, 0],
    stemStart: [0, 2.91, 0],
    stemEnd: [0, 3.08, 0],
  },
  {
    axis: 'Z',
    radius: 2.92,
    rotation: [0, 0, 0],
    labelPos: [0, 0, 3.24],
    stemStart: [0, 0, 3.01],
    stemEnd: [0, 0, 3.08],
  },
];

const ARC_SEGMENTS = 72;
const ARC_CENTER_OFFSET = -0.032;
const ARC_HALF_WIDTH = 0.016;
const DEG2RAD = Math.PI / 180;

const POSITIVE_COLOR = new Color('#22c55e');
const NEGATIVE_COLOR = new Color('#ef4444');
const GUIDE_COLOR = new Color('#1fd65c');
const ORIGIN_PIP_COLOR = new Color('#b6ffcc');

interface RingResource {
  axis: AxisKey;
  arcRadius: number;
  rotation: [number, number, number];
  labelPos: [number, number, number];
  baseGeo: TorusGeometry;
  baseMat: MeshBasicMaterial;
  tickGeo: BufferGeometry;
  arcGeo: BufferGeometry;
  positions: Float32Array;
  posAttr: BufferAttribute;
  arcMat: MeshBasicMaterial;
  tipMat: MeshBasicMaterial;
  tipMesh: Mesh;
  stemGeo: BufferGeometry;
  labelTexture: CanvasTexture;
  spriteMat: SpriteMaterial;
}

interface AxisRingBundle {
  rings: RingResource[];
  originGeo: SphereGeometry;
  originMat: MeshBasicMaterial;
  tickMat: LineBasicMaterial;
  stemMat: LineBasicMaterial;
  tipGeo: SphereGeometry;
  isDisposed: () => boolean;
  refreshTextures: () => void;
  dispose: () => void;
}

const lastRingState = new WeakMap<
  RingResource,
  { deg: number; positive: boolean }
>();

function noopRaycast(): void {
  // Non-interactive visual guide; never intercepts pointer events
}

function createTickGeometry(radius: number): BufferGeometry {
  const tickCount = 24;
  const verts = new Float32Array(tickCount * 2 * 3);
  for (let i = 0; i < tickCount; i++) {
    const rad = (i / tickCount) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const isMedium = i % 3 === 0;
    // Placed strictly outside the base torus (radius + 0.018 .. radius + 0.088)
    const inner = radius + 0.018;
    const outer = radius + (isMajor ? 0.088 : isMedium ? 0.068 : 0.052);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const base = i * 6;
    verts[base] = inner * cos;
    verts[base + 1] = inner * sin;
    verts[base + 2] = 0;
    verts[base + 3] = outer * cos;
    verts[base + 4] = outer * sin;
    verts[base + 5] = 0;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(verts, 3));
  return geo;
}

function createArcGeometry(): {
  geo: BufferGeometry;
  positions: Float32Array;
  posAttr: BufferAttribute;
} {
  const vertexCount = (ARC_SEGMENTS + 1) * 2;
  const positions = new Float32Array(vertexCount * 3);
  const indices: number[] = [];
  for (let i = 0; i < ARC_SEGMENTS; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geo = new BufferGeometry();
  const posAttr = new BufferAttribute(positions, 3);
  geo.setAttribute('position', posAttr);
  geo.setIndex(indices);
  geo.setDrawRange(0, 0);
  return { geo, positions, posAttr };
}

function createAxisLabelTexture(axis: AxisKey): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 96, 96);
    ctx.fillStyle = 'rgba(2, 12, 7, 0.92)';
    ctx.strokeStyle = 'rgba(51, 255, 119, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.rect(14, 14, 68, 68);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#b6ffcc';
    ctx.font = 'bold 44px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(axis, 48, 50);
  }
  const texture = new CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function writeArcGeometry(
  ring: RingResource,
  angleDeg: number,
  isPositive: boolean
): void {
  const { arcRadius, positions, posAttr, arcGeo, arcMat, tipMesh, tipMat } = ring;
  const targetColor = isPositive ? POSITIVE_COLOR : NEGATIVE_COLOR;
  arcMat.color.copy(targetColor);
  tipMat.color.copy(targetColor);

  const angleRad = angleDeg * DEG2RAD;
  tipMesh.position.set(
    arcRadius * Math.cos(angleRad),
    arcRadius * Math.sin(angleRad),
    0
  );

  if (Math.abs(angleDeg) < 0.5) {
    arcGeo.setDrawRange(0, 0);
    return;
  }

  const inner = arcRadius - ARC_HALF_WIDTH;
  const outer = arcRadius + ARC_HALF_WIDTH;

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const theta = (i / ARC_SEGMENTS) * angleRad;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const idx = i * 6;
    positions[idx] = inner * cos;
    positions[idx + 1] = inner * sin;
    positions[idx + 2] = 0;
    positions[idx + 3] = outer * cos;
    positions[idx + 4] = outer * sin;
    positions[idx + 5] = 0;
  }

  posAttr.needsUpdate = true;
  arcGeo.setDrawRange(0, ARC_SEGMENTS * 6);
}

function syncRingArc(
  ring: RingResource,
  angleDeg: number,
  isPositive: boolean
): void {
  const prev = lastRingState.get(ring);
  if (
    prev &&
    prev.positive === isPositive &&
    Math.abs(angleDeg - prev.deg) <= 0.1
  ) {
    return;
  }

  writeArcGeometry(ring, angleDeg, isPositive);
  lastRingState.set(ring, { deg: angleDeg, positive: isPositive });
}

function createAxisRingBundle(): AxisRingBundle {
  const disposables: { dispose: () => void }[] = [];

  const tipGeo = new SphereGeometry(0.048, 12, 12);
  const originGeo = new SphereGeometry(0.028, 10, 10);
  const originMat = new MeshBasicMaterial({
    color: ORIGIN_PIP_COLOR,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const tickMat = new LineBasicMaterial({
    color: GUIDE_COLOR,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const stemMat = new LineBasicMaterial({
    color: ORIGIN_PIP_COLOR,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  disposables.push(tipGeo, originGeo, originMat, tickMat, stemMat);

  const initial = getCubeOrientation();
  const rings: RingResource[] = [];

  for (const spec of RING_SPECS) {
    const arcRadius = spec.radius + ARC_CENTER_OFFSET;

    const baseGeo = new TorusGeometry(spec.radius, 0.009, 8, 96);
    const baseMat = new MeshBasicMaterial({
      color: GUIDE_COLOR,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    const tickGeo = createTickGeometry(spec.radius);

    const { geo: arcGeo, positions, posAttr } = createArcGeometry();
    const arcMat = new MeshBasicMaterial({
      color: POSITIVE_COLOR,
      side: DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const tipMat = new MeshBasicMaterial({
      color: POSITIVE_COLOR,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
    });
    const tipMesh = new Mesh(tipGeo, tipMat);
    tipMesh.renderOrder = 4;
    tipMesh.raycast = noopRaycast;

    const stemGeo = new BufferGeometry();
    stemGeo.setAttribute(
      'position',
      new BufferAttribute(
        new Float32Array([...spec.stemStart, ...spec.stemEnd]),
        3
      )
    );

    const labelTexture = createAxisLabelTexture(spec.axis);
    const spriteMat = new SpriteMaterial({
      map: labelTexture,
      transparent: true,
      depthWrite: false,
    });

    disposables.push(
      baseGeo,
      baseMat,
      tickGeo,
      arcGeo,
      arcMat,
      tipMat,
      stemGeo,
      labelTexture,
      spriteMat
    );

    const ring: RingResource = {
      axis: spec.axis,
      arcRadius,
      rotation: spec.rotation,
      labelPos: spec.labelPos,
      baseGeo,
      baseMat,
      tickGeo,
      arcGeo,
      positions,
      posAttr,
      arcMat,
      tipMat,
      tipMesh,
      stemGeo,
      labelTexture,
      spriteMat,
    };

    const deg =
      spec.axis === 'X'
        ? initial.xDeg
        : spec.axis === 'Y'
          ? initial.yDeg
          : initial.zDeg;
    const positive =
      spec.axis === 'X'
        ? initial.xPositive
        : spec.axis === 'Y'
          ? initial.yPositive
          : initial.zPositive;
    syncRingArc(ring, deg, positive);
    rings.push(ring);
  }

  let disposed = false;

  return {
    rings,
    originGeo,
    originMat,
    tickMat,
    stemMat,
    tipGeo,
    isDisposed: () => disposed,
    refreshTextures: () => {
      for (const ring of rings) {
        ring.labelTexture.needsUpdate = true;
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}

export const AxisRings3D = memo(function AxisRings3D({
  restoreVersion = 0,
}: {
  restoreVersion?: number;
}) {
  const bundle = useMemo(() => createAxisRingBundle(), []);
  const disposeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (disposeTimerRef.current !== null) {
      clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = null;
    }
    return () => {
      disposeTimerRef.current = setTimeout(() => {
        disposeTimerRef.current = null;
        bundle.dispose();
      }, 0);
    };
  }, [bundle]);

  useEffect(() => {
    if (restoreVersion > 0) {
      bundle.refreshTextures();
    }
  }, [bundle, restoreVersion]);

  useFrame(() => {
    const snap = getCubeOrientation();
    for (const ring of bundle.rings) {
      if (ring.axis === 'X') {
        syncRingArc(ring, snap.xDeg, snap.xPositive);
      } else if (ring.axis === 'Y') {
        syncRingArc(ring, snap.yDeg, snap.yPositive);
      } else {
        syncRingArc(ring, snap.zDeg, snap.zPositive);
      }
    }
  });

  return (
    <group name="cube-axis-rings">
      {bundle.rings.map((ring) => (
        <group key={ring.axis}>
          <group
            name={`axis-ring-${ring.axis.toLowerCase()}`}
            rotation={ring.rotation}
          >
            <mesh
              geometry={ring.baseGeo}
              material={ring.baseMat}
              renderOrder={1}
              raycast={noopRaycast}
            />
            <lineSegments
              geometry={ring.tickGeo}
              material={bundle.tickMat}
              renderOrder={2}
              raycast={noopRaycast}
            />
            <mesh
              geometry={ring.arcGeo}
              material={ring.arcMat}
              renderOrder={3}
              frustumCulled={false}
              raycast={noopRaycast}
            />
            <mesh
              geometry={bundle.originGeo}
              material={bundle.originMat}
              position={[ring.arcRadius, 0, 0]}
              renderOrder={4}
              raycast={noopRaycast}
            />
            <primitive object={ring.tipMesh} />
          </group>

          <lineSegments
            geometry={ring.stemGeo}
            material={bundle.stemMat}
            renderOrder={5}
            raycast={noopRaycast}
          />
          <sprite
            material={ring.spriteMat}
            position={ring.labelPos}
            scale={[0.38, 0.38, 0.38]}
            renderOrder={5}
            raycast={noopRaycast}
          />
        </group>
      ))}
    </group>
  );
});
