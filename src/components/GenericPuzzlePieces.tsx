import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  ExtrudeGeometry,
  Matrix4,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  Vector3,
  type Group,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  mergeVertices,
  toCreasedNormals,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_INNER_BODY_COLOR, getInnerBodyPalette } from '../lib/innerBodyTheme';
import { registerTwistyPieceVisual } from '../lib/puzzles/genericEngine';
import {
  getTangentBasis,
  pillowPoint,
  subdivideFaceWithPillow,
  vecAdd,
  vecDot,
  vecNormalize,
  vecSub,
} from '../lib/puzzles/polyhedron';
import { getTwistyPuzzleDefinition } from '../lib/puzzles/registry';
import type {
  GenericPuzzleMode,
  PolygonFace,
  PolyhedronPillowConfig,
  RoundedBoxSticker,
  TwistyPieceSpec,
  Vec3,
} from '../lib/puzzles/types';

const DEFAULT_PALETTE = getInnerBodyPalette(DEFAULT_INNER_BODY_COLOR);

const BLACK_BODY_MATERIAL = new MeshPhysicalMaterial({
  color: DEFAULT_PALETTE.gearHousing,
  roughness: 0.28,
  metalness: 0.06,
  clearcoat: 0.55,
  clearcoatRoughness: 0.18,
  reflectivity: 0.8,
});

const CORE_SPHERE_MATERIAL = new MeshStandardMaterial({
  color: DEFAULT_PALETTE.gearCoreSphere,
  roughness: 0.52,
  metalness: 0.25,
});

const stickerMaterials = new Map<string, MeshPhysicalMaterial>();
function getStickerMaterial(color: string): MeshPhysicalMaterial {
  let mat = stickerMaterials.get(color);
  if (!mat) {
    mat = new MeshPhysicalMaterial({
      color,
      roughness: 0.2,
      metalness: 0.04,
      clearcoat: 0.6,
      clearcoatRoughness: 0.14,
      reflectivity: 0.82,
    });
    stickerMaterials.set(color, mat);
  }
  return mat;
}

function createRoundedRectStickerGeometry(
  w: number,
  h: number,
  r: number
): BufferGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw * 0.45, hh * 0.45);
  const shape = new Shape();
  shape.moveTo(-hw + cr, -hh);
  shape.lineTo(hw - cr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  shape.lineTo(hw, hh - cr);
  shape.quadraticCurveTo(hw, hh, hw - cr, hh);
  shape.lineTo(-hw + cr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  shape.lineTo(-hw, -hh + cr);
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);

  const raw = new ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 4,
    curveSegments: 24,
  });
  raw.translate(0, 0, -0.004);
  const indexed = mergeVertices(raw, 1e-4);
  raw.dispose();
  const creased = toCreasedNormals(indexed, Math.PI / 5);
  indexed.dispose();
  return creased;
}

const roundedRectGeoCache = new Map<string, BufferGeometry>();
function getCachedRoundedRectSticker(w: number, h: number, r: number): BufferGeometry {
  const key = `${w.toFixed(4)}x${h.toFixed(4)}x${r.toFixed(4)}`;
  let geo = roundedRectGeoCache.get(key);
  if (!geo) {
    geo = createRoundedRectStickerGeometry(w, h, r);
    roundedRectGeoCache.set(key, geo);
  }
  return geo;
}

const roundedBoxGeoCache = new Map<string, BufferGeometry>();
function getCachedRoundedBoxGeometry(
  size: Vec3,
  radius: number,
  segments: number
): BufferGeometry {
  const key = `${size[0].toFixed(4)}:${size[1].toFixed(4)}:${size[2].toFixed(4)}:${radius.toFixed(4)}:${segments}`;
  let geo = roundedBoxGeoCache.get(key);
  if (!geo) {
    geo = new RoundedBoxGeometry(size[0], size[1], size[2], segments, radius);
    roundedBoxGeoCache.set(key, geo);
  }
  return geo;
}

function buildTriangleGeometryFromFaces(
  faces: readonly PolygonFace[],
  creaseAngleRad: number
): BufferGeometry {
  const positions: number[] = [];

  for (const face of faces) {
    const verts = face.vertices;
    if (verts.length < 3) continue;
    for (let i = 1; i < verts.length - 1; i++) {
      const a = verts[0];
      const b = verts[i];
      const c = verts[i + 1];
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    }
  }

  const raw = new BufferGeometry();
  raw.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  const indexed = mergeVertices(raw, 1e-4);
  raw.dispose();
  const creased = toCreasedNormals(indexed, creaseAngleRad);
  indexed.dispose();
  return creased;
}

function buildRoundedPolygonStickerGeometry(
  face: PolygonFace,
  extrudeDepth = 0.011,
  bevelThickness = 0.007
): BufferGeometry {
  const verts = face.vertices;
  const n = vecNormalize(face.normal);
  const { u, v } = getTangentBasis(n);

  const center: Vec3 = verts
    .reduce<Vec3>(
      (acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]],
      [0, 0, 0]
    )
    .map((val) => val / Math.max(1, verts.length)) as Vec3;

  const pts2d = verts.map((p): [number, number] => {
    const d = vecSub(p, center);
    return [vecDot(d, u), vecDot(d, v)];
  });

  const shape = new Shape();
  const fillet = 0.14;
  for (let i = 0; i < pts2d.length; i++) {
    const prev = pts2d[(i - 1 + pts2d.length) % pts2d.length];
    const curr = pts2d[i];
    const next = pts2d[(i + 1) % pts2d.length];

    const pIn: [number, number] = [
      curr[0] + (prev[0] - curr[0]) * fillet,
      curr[1] + (prev[1] - curr[1]) * fillet,
    ];
    const pOut: [number, number] = [
      curr[0] + (next[0] - curr[0]) * fillet,
      curr[1] + (next[1] - curr[1]) * fillet,
    ];

    if (i === 0) {
      shape.moveTo(pIn[0], pIn[1]);
    } else {
      shape.lineTo(pIn[0], pIn[1]);
    }
    shape.quadraticCurveTo(curr[0], curr[1], pOut[0], pOut[1]);
  }
  shape.closePath();

  const raw = new ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize: 0.007,
    bevelSegments: 4,
    curveSegments: 24,
  });
  raw.translate(0, 0, -0.004);

  // Transform from tangent (u, v, n) frame back into piece local 3D space
  const basisMatrix = new Matrix4().makeBasis(
    new Vector3(u[0], u[1], u[2]),
    new Vector3(v[0], v[1], v[2]),
    new Vector3(n[0], n[1], n[2])
  );
  basisMatrix.setPosition(center[0], center[1], center[2]);
  raw.applyMatrix4(basisMatrix);

  const indexed = mergeVertices(raw, 1e-4);
  raw.dispose();
  const creased = toCreasedNormals(indexed, Math.PI / 5);
  indexed.dispose();
  return creased;
}

function buildPillowedStickerGeometry(
  face: PolygonFace,
  pillow: PolyhedronPillowConfig
): BufferGeometry {
  const topTris = subdivideFaceWithPillow(
    face,
    pillow.homePos,
    pillow.subdivisions,
    pillow.strength,
    pillow.maxRadius,
    pillow.clampRadius,
    0.017
  );

  // Add side perimeter skirt connecting lifted boundary edges down to the dome surface
  const positions: number[] = [];
  for (const tri of topTris) {
    for (const p of tri.vertices) {
      positions.push(p[0], p[1], p[2]);
    }
  }

  const n = vecNormalize(face.normal);
  const N = Math.max(1, pillow.subdivisions);
  const verts = face.vertices;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    for (let s = 0; s < N; s++) {
      const t0 = s / N;
      const t1 = (s + 1) / N;
      const p0Local: Vec3 = [
        a[0] + (b[0] - a[0]) * t0,
        a[1] + (b[1] - a[1]) * t0,
        a[2] + (b[2] - a[2]) * t0,
      ];
      const p1Local: Vec3 = [
        a[0] + (b[0] - a[0]) * t1,
        a[1] + (b[1] - a[1]) * t1,
        a[2] + (b[2] - a[2]) * t1,
      ];

      const w0 = pillowPoint(
        vecAdd(p0Local, pillow.homePos),
        pillow.strength,
        pillow.maxRadius,
        pillow.clampRadius
      );
      const w1 = pillowPoint(
        vecAdd(p1Local, pillow.homePos),
        pillow.strength,
        pillow.maxRadius,
        pillow.clampRadius
      );

      const b0 = vecSub(w0, pillow.homePos);
      const b1 = vecSub(w1, pillow.homePos);
      const u0: Vec3 = [
        b0[0] + n[0] * 0.017,
        b0[1] + n[1] * 0.017,
        b0[2] + n[2] * 0.017,
      ];
      const u1: Vec3 = [
        b1[0] + n[0] * 0.017,
        b1[1] + n[1] * 0.017,
        b1[2] + n[2] * 0.017,
      ];

      // Two triangles forming outward-facing bevel skirt
      positions.push(
        u0[0], u0[1], u0[2],
        b0[0], b0[1], b0[2],
        b1[0], b1[1], b1[2],
        u0[0], u0[1], u0[2],
        b1[0], b1[1], b1[2],
        u1[0], u1[1], u1[2]
      );
    }
  }

  const raw = new BufferGeometry();
  raw.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  const indexed = mergeVertices(raw, 1e-4);
  raw.dispose();
  const creased = toCreasedNormals(indexed, Math.PI / 3);
  indexed.dispose();
  return creased;
}

interface BuiltPolyPieceAssets {
  bodyGeometry: BufferGeometry;
  stickers: Array<{ geometry: BufferGeometry; color: string }>;
}

const polyPieceAssetCache = new Map<string, BuiltPolyPieceAssets>();
function getPolyPieceAssets(spec: TwistyPieceSpec): BuiltPolyPieceAssets {
  let cached = polyPieceAssetCache.get(spec.id);
  if (cached) return cached;

  if (spec.body.kind !== 'convex-polyhedron') {
    throw new Error(`Expected convex-polyhedron spec for ${spec.id}`);
  }

  const { bodyFaces, stickerFaces, pillow } = spec.body;

  let finalBodyFaces: readonly PolygonFace[] = bodyFaces;
  let bodyCreaseAngle = Math.PI / 5;
  if (pillow) {
    finalBodyFaces = bodyFaces.flatMap((face) =>
      subdivideFaceWithPillow(
        face,
        pillow.homePos,
        pillow.subdivisions,
        pillow.strength,
        pillow.maxRadius,
        pillow.clampRadius,
        0
      )
    );
    bodyCreaseAngle = Math.PI / 3;
  }

  const bodyGeometry = buildTriangleGeometryFromFaces(
    finalBodyFaces,
    bodyCreaseAngle
  );
  const stickers = stickerFaces.map((sf) => ({
    color: sf.color,
    geometry: pillow
      ? buildPillowedStickerGeometry(sf, pillow)
      : buildRoundedPolygonStickerGeometry(
          sf,
          sf.extrudeDepth ?? 0.011,
          sf.bevelThickness ?? 0.007
        ),
  }));

  cached = { bodyGeometry, stickers };
  polyPieceAssetCache.set(spec.id, cached);
  return cached;
}

const stickerRotationEulerCache = new WeakMap<
  RoundedBoxSticker,
  { pos: [number, number, number]; quat: [number, number, number, number] }
>();

function getBoxStickerPose(sticker: RoundedBoxSticker): {
  pos: [number, number, number];
  quat: [number, number, number, number];
} {
  let cached = stickerRotationEulerCache.get(sticker);
  if (!cached) {
    const m = new Matrix4().makeBasis(
      new Vector3(sticker.u[0], sticker.u[1], sticker.u[2]),
      new Vector3(sticker.v[0], sticker.v[1], sticker.v[2]),
      new Vector3(sticker.normal[0], sticker.normal[1], sticker.normal[2])
    );
    const q = new Quaternion().setFromRotationMatrix(m);
    cached = {
      pos: [
        sticker.normal[0] * sticker.offset,
        sticker.normal[1] * sticker.offset,
        sticker.normal[2] * sticker.offset,
      ],
      quat: [q.x, q.y, q.z, q.w],
    };
    stickerRotationEulerCache.set(sticker, cached);
  }
  return cached;
}

const GenericPieceMesh = memo(function GenericPieceMesh({
  spec,
}: {
  spec: TwistyPieceSpec;
}) {
  const groupRef = useRef<Group>(null);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    return registerTwistyPieceVisual(spec.id, group);
  }, [spec.id]);

  if (spec.body.kind === 'rounded-box') {
    const boxBodyGeo = getCachedRoundedBoxGeometry(
      spec.body.size,
      spec.body.radius,
      spec.body.segments ?? 4
    );

    return (
      <group ref={groupRef}>
        <mesh
          geometry={boxBodyGeo}
          material={BLACK_BODY_MATERIAL}
          castShadow
          receiveShadow
        />
        {spec.body.stickers.map((sticker, idx) => {
          const pose = getBoxStickerPose(sticker);
          const geo = getCachedRoundedRectSticker(
            sticker.width,
            sticker.height,
            sticker.cornerRadius
          );
          return (
            <mesh
              key={idx}
              geometry={geo}
              material={getStickerMaterial(sticker.color)}
              position={pose.pos}
              quaternion={pose.quat}
              castShadow
              receiveShadow
            />
          );
        })}
      </group>
    );
  }

  const assets = getPolyPieceAssets(spec);

  return (
    <group ref={groupRef}>
      <mesh
        geometry={assets.bodyGeometry}
        material={BLACK_BODY_MATERIAL}
        castShadow
        receiveShadow
      />
      {assets.stickers.map((s, idx) => (
        <mesh
          key={idx}
          geometry={s.geometry}
          material={getStickerMaterial(s.color)}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
});

export const GenericPuzzlePieces = memo(function GenericPuzzlePieces({
  mode,
}: {
  mode: GenericPuzzleMode;
}) {
  const def = useMemo(() => getTwistyPuzzleDefinition(mode), [mode]);

  return (
    <group name={`generic-puzzle-${mode}`}>
      <mesh material={CORE_SPHERE_MATERIAL}>
        <sphereGeometry args={[def.coreRadius, 32, 24]} />
      </mesh>
      {def.pieces.map((spec) => (
        <GenericPieceMesh key={spec.id} spec={spec} />
      ))}
    </group>
  );
});
