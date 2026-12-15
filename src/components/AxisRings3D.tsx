import { memo, useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Sprite,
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
    radius: 2.68,
    rotation: [0, Math.PI / 2, 0],
    labelPos: [3.14, 0, 0],
    stemStart: [2.68, 0, 0],
    stemEnd: [2.98, 0, 0],
  },
  {
    axis: 'Y',
    radius: 2.75,
    rotation: [-Math.PI / 2, 0, 0],
    labelPos: [0, 3.14, 0],
    stemStart: [0, 2.75, 0],
    stemEnd: [0, 2.98, 0],
  },
  {
    axis: 'Z',
    radius: 2.82,
    rotation: [0, 0, 0],
    labelPos: [0, 0, 3.14],
    stemStart: [0, 0, 2.82],
    stemEnd: [0, 0, 2.98],
  },
];

const ARC_SEGMENTS = 72;
const ARC_HALF_WIDTH = 0.032;
const DEG2RAD = Math.PI / 180;
const POSITIVE_COLOR = new Color('#22c55e');
const NEGATIVE_COLOR = new Color('#ef4444');
const GUIDE_COLOR = new Color('#1fd65c');
const ORIGIN_PIP_COLOR = new Color('#b6ffcc');

interface RingHandle {
  axis: AxisKey;
  radius: number;
  prevDeg: number;
  positions: Float32Array;
  posAttr: BufferAttribute;
  arcGeo: BufferGeometry;
  arcMat: MeshBasicMaterial;
  tipMesh: Mesh;
  tipMat: MeshBasicMaterial;
}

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
    const inner = radius - (isMajor ? 0.075 : isMedium ? 0.05 : 0.03);
    const outer = radius + (isMajor ? 0.075 : isMedium ? 0.05 : 0.03);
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

function updateArcBuffer(handle: RingHandle, angleDeg: number): void {
  const { radius, positions, posAttr, arcGeo, arcMat, tipMesh, tipMat } = handle;
  const isPositive = angleDeg >= 0;
  const targetColor = isPositive ? POSITIVE_COLOR : NEGATIVE_COLOR;
  arcMat.color.copy(targetColor);
  tipMat.color.copy(targetColor);

  const angleRad = angleDeg * DEG2RAD;
  tipMesh.position.set(radius * Math.cos(angleRad), radius * Math.sin(angleRad), 0);

  if (Math.abs(angleDeg) < 0.25) {
    arcGeo.setDrawRange(0, 0);
    return;
  }

  const inner = radius - ARC_HALF_WIDTH;
  const outer = radius + ARC_HALF_WIDTH;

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

const ringHandles: RingHandle[] = [];

export const AxisRings3D = memo(function AxisRings3D() {
  const rootRef = useRef<Group>(null);

  useEffect(() => {
    const container = rootRef.current;
    if (!container) return;

    const disposables: { dispose: () => void }[] = [];
    const createdGroups: Group[] = [];
    const handles: RingHandle[] = [];

    const tipGeo = new SphereGeometry(0.052, 12, 12);
    const originGeo = new SphereGeometry(0.032, 10, 10);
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

    for (const spec of RING_SPECS) {
      const ringGroup = new Group();
      ringGroup.name = `axis-ring-${spec.axis.toLowerCase()}`;
      ringGroup.rotation.set(...spec.rotation);

      // Base circular guide ring
      const baseGeo = new TorusGeometry(spec.radius, 0.01, 8, 96);
      const baseMat = new MeshBasicMaterial({
        color: GUIDE_COLOR,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const baseMesh = new Mesh(baseGeo, baseMat);
      baseMesh.raycast = noopRaycast;
      ringGroup.add(baseMesh);
      disposables.push(baseGeo, baseMat);

      // Degree tick marks
      const tickGeo = createTickGeometry(spec.radius);
      const tickLines = new LineSegments(tickGeo, tickMat);
      tickLines.raycast = noopRaycast;
      ringGroup.add(tickLines);
      disposables.push(tickGeo);

      // 0° origin reference pip
      const originMesh = new Mesh(originGeo, originMat);
      originMesh.position.set(spec.radius, 0, 0);
      originMesh.raycast = noopRaycast;
      ringGroup.add(originMesh);

      // Dynamic angle ribbon arc
      const { geo: arcGeo, positions, posAttr } = createArcGeometry();
      const arcMat = new MeshBasicMaterial({
        color: POSITIVE_COLOR,
        side: DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const arcMesh = new Mesh(arcGeo, arcMat);
      arcMesh.frustumCulled = false;
      arcMesh.raycast = noopRaycast;
      ringGroup.add(arcMesh);
      disposables.push(arcGeo, arcMat);

      // Live tip marker at end of angle arc
      const tipMat = new MeshBasicMaterial({
        color: POSITIVE_COLOR,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
      });
      const tipMesh = new Mesh(tipGeo, tipMat);
      tipMesh.raycast = noopRaycast;
      ringGroup.add(tipMesh);
      disposables.push(tipMat);

      container.add(ringGroup);
      createdGroups.push(ringGroup);

      const handle: RingHandle = {
        axis: spec.axis,
        radius: spec.radius,
        prevDeg: Number.NaN,
        positions,
        posAttr,
        arcGeo,
        arcMat,
        tipMesh,
        tipMat,
      };
      const initialDeg =
        spec.axis === 'X'
          ? initial.xDeg
          : spec.axis === 'Y'
            ? initial.yDeg
            : initial.zDeg;
      updateArcBuffer(handle, initialDeg);
      handle.prevDeg = initialDeg;
      handles.push(handle);

      // World-space stem + camera-facing X / Y / Z badge sprite
      const markerGroup = new Group();
      const stemGeo = new BufferGeometry();
      stemGeo.setAttribute(
        'position',
        new BufferAttribute(
          new Float32Array([...spec.stemStart, ...spec.stemEnd]),
          3
        )
      );
      const stemLine = new LineSegments(stemGeo, stemMat);
      stemLine.raycast = noopRaycast;
      markerGroup.add(stemLine);
      disposables.push(stemGeo);

      const labelTexture = createAxisLabelTexture(spec.axis);
      const spriteMat = new SpriteMaterial({
        map: labelTexture,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new Sprite(spriteMat);
      sprite.position.set(...spec.labelPos);
      sprite.scale.set(0.38, 0.38, 0.38);
      sprite.raycast = noopRaycast;
      markerGroup.add(sprite);
      disposables.push(labelTexture, spriteMat);

      container.add(markerGroup);
      createdGroups.push(markerGroup);
    }

    ringHandles.length = 0;
    ringHandles.push(...handles);

    return () => {
      ringHandles.length = 0;
      for (const grp of createdGroups) {
        container.remove(grp);
      }
      for (const item of disposables) {
        item.dispose();
      }
    };
  }, []);

  useFrame(() => {
    if (ringHandles.length === 0) return;

    const snap = getCubeOrientation();
    for (const handle of ringHandles) {
      const deg =
        handle.axis === 'X'
          ? snap.xDeg
          : handle.axis === 'Y'
            ? snap.yDeg
            : snap.zDeg;
      if (Math.abs(deg - handle.prevDeg) > 0.05) {
        updateArcBuffer(handle, deg);
        handle.prevDeg = deg;
      }
    }
  });

  return <group ref={rootRef} name="cube-axis-rings" />;
});
