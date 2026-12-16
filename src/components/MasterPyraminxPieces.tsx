import { memo, useLayoutEffect, useRef } from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  ExtrudeGeometry,
  MeshStandardMaterial,
  Object3D,
  Shape,
} from 'three';
import { subscribeInnerBodyColor } from '../lib/innerBodyTheme';
import {
  MASTER_PYRAMINX_SPECS,
  PYRAMINX_FACE_COLORS,
  PYRAMINX_STICKER_RADIUS,
  registerPyraminxPieceVisual,
  unregisterPyraminxPieceVisual,
  type PyraminxPieceSpec,
  type PyraminxStickerSpec,
} from '../lib/masterPyraminx';

const bodyMaterial = new MeshStandardMaterial({
  roughness: 0.38,
  metalness: 0.08,
});

subscribeInnerBodyColor((_color, palette) => {
  bodyMaterial.color.set(palette.pyraminxBody);
});

const stickerMaterials = new Map<string, MeshStandardMaterial>();
function getStickerMaterial(color: string): MeshStandardMaterial {
  let mat = stickerMaterials.get(color);
  if (!mat) {
    mat = new MeshStandardMaterial({
      color,
      roughness: 0.28,
      metalness: 0.04,
    });
    stickerMaterials.set(color, mat);
  }
  return mat;
}
// Pre-warm all 4 face materials
for (const c of PYRAMINX_FACE_COLORS) {
  getStickerMaterial(c);
}

function createRoundedTriangleStickerGeometry(): ExtrudeGeometry {
  const r = PYRAMINX_STICKER_RADIUS;
  const halfW = (r * Math.sqrt(3)) / 2;
  const v0: [number, number] = [0, r];
  const v1: [number, number] = [-halfW, -r / 2];
  const v2: [number, number] = [halfW, -r / 2];
  const f = 0.16;

  const lerpPt = (
    a: [number, number],
    b: [number, number],
    t: number
  ): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  const p01 = lerpPt(v0, v1, f);
  const p10 = lerpPt(v1, v0, f);
  const p12 = lerpPt(v1, v2, f);
  const p21 = lerpPt(v2, v1, f);
  const p20 = lerpPt(v2, v0, f);
  const p02 = lerpPt(v0, v2, f);

  const shape = new Shape();
  shape.moveTo(p01[0], p01[1]);
  shape.lineTo(p10[0], p10[1]);
  shape.quadraticCurveTo(v1[0], v1[1], p12[0], p12[1]);
  shape.lineTo(p21[0], p21[1]);
  shape.quadraticCurveTo(v2[0], v2[1], p20[0], p20[1]);
  shape.lineTo(p02[0], p02[1]);
  shape.quadraticCurveTo(v0[0], v0[1], p01[0], p01[1]);

  const geo = new ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.011,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.008);
  geo.computeVertexNormals();
  return geo;
}

const stickerGeometry = createRoundedTriangleStickerGeometry();

const bodyGeometryCache = new Map<string, BufferGeometry>();
function getPieceBodyGeometry(spec: PyraminxPieceSpec): BufferGeometry {
  let geo = bodyGeometryCache.get(spec.id);
  if (geo) return geo;

  const positions = new Float32Array(spec.bodyFaces.length * 9);
  let offset = 0;
  for (const [a, b, c] of spec.bodyFaces) {
    const va = spec.localVertices[a];
    const vb = spec.localVertices[b];
    const vc = spec.localVertices[c];
    positions[offset++] = va[0];
    positions[offset++] = va[1];
    positions[offset++] = va[2];
    positions[offset++] = vb[0];
    positions[offset++] = vb[1];
    positions[offset++] = vb[2];
    positions[offset++] = vc[0];
    positions[offset++] = vc[1];
    positions[offset++] = vc[2];
  }

  geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  bodyGeometryCache.set(spec.id, geo);
  return geo;
}

const PyraminxPieceMesh = memo(function PyraminxPieceMesh({
  spec,
}: {
  spec: PyraminxPieceSpec;
}) {
  const groupRef = useRef<Object3D>(null);
  const bodyGeo = getPieceBodyGeometry(spec);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    registerPyraminxPieceVisual(spec.id, group);
    return () => {
      unregisterPyraminxPieceVisual(spec.id, group);
    };
  }, [spec.id]);

  return (
    <group ref={groupRef} position={spec.homeCenter} castShadow receiveShadow>
      <mesh
        geometry={bodyGeo}
        material={bodyMaterial}
        castShadow
        receiveShadow
      />
      {spec.outerStickers.map((sticker: PyraminxStickerSpec) => (
        <mesh
          key={sticker.faceIndex}
          geometry={stickerGeometry}
          material={getStickerMaterial(sticker.color)}
          position={sticker.position}
          rotation={sticker.rotation}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
});

export const MasterPyraminxPieces = memo(function MasterPyraminxPieces() {
  return (
    <group name="master-pyraminx-root">
      {MASTER_PYRAMINX_SPECS.map((spec) => (
        <PyraminxPieceMesh key={spec.id} spec={spec} />
      ))}
    </group>
  );
});
