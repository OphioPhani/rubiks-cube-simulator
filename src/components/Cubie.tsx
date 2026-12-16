import { memo, useLayoutEffect, useRef } from 'react';
import {
  BoxGeometry,
  MeshStandardMaterial,
  Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Cubie as CubieType, CubieSticker } from '../lib/cube';
import { CUBIE_SIZE, STICKER_SIZE, STICKER_THICKNESS } from '../lib/cube';
import { getMirrorGoldMaterial } from '../lib/goldEnvironment';
import { subscribeInnerBodyColor } from '../lib/innerBodyTheme';
import {
  DEFAULT_CUBE_MODE,
  getMirrorCubieSpec,
  MIRROR_TILE_THICKNESS,
  type CubeMode,
} from '../lib/mirrorCube';
import {
  registerCubieVisual,
  unregisterCubieVisual,
} from '../lib/transformStore';

interface CubieProps {
  cubie: CubieType;
  cubeMode?: CubeMode;
}

const cubieBoxGeometry = new BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);

const stickerGeometry = new RoundedBoxGeometry(
  STICKER_SIZE,
  STICKER_SIZE,
  STICKER_THICKNESS,
  3,
  0.015
);

const plasticMaterial = new MeshStandardMaterial({
  roughness: 0.4,
  metalness: 0.08,
});

const mirrorBodyMaterial = new MeshStandardMaterial({
  roughness: 0.42,
  metalness: 0.15,
});

subscribeInnerBodyColor((_color, palette) => {
  plasticMaterial.color.set(palette.rubikPlastic);
  mirrorBodyMaterial.color.set(palette.mirrorBody);
});

const mirrorBodyGeometries = new Map<string, RoundedBoxGeometry>();
function getMirrorBodyGeometry(
  bodySize: readonly [number, number, number]
): RoundedBoxGeometry {
  const key = `${bodySize[0].toFixed(4)}:${bodySize[1].toFixed(4)}:${bodySize[2].toFixed(4)}`;
  let geo = mirrorBodyGeometries.get(key);
  if (!geo) {
    geo = new RoundedBoxGeometry(bodySize[0], bodySize[1], bodySize[2], 2, 0.032);
    mirrorBodyGeometries.set(key, geo);
  }
  return geo;
}

const mirrorTileGeometries = new Map<string, RoundedBoxGeometry>();
function getMirrorTileGeometry(tileSize: readonly [number, number]): RoundedBoxGeometry {
  const key = `${tileSize[0].toFixed(4)}:${tileSize[1].toFixed(4)}`;
  let geo = mirrorTileGeometries.get(key);
  if (!geo) {
    geo = new RoundedBoxGeometry(
      tileSize[0],
      tileSize[1],
      MIRROR_TILE_THICKNESS,
      3,
      0.012
    );
    mirrorTileGeometries.set(key, geo);
  }
  return geo;
}

const stickerMaterials = new Map<string, MeshStandardMaterial>();

function getStickerMaterial(color: string): MeshStandardMaterial {
  let mat = stickerMaterials.get(color);
  if (!mat) {
    mat = new MeshStandardMaterial({
      color,
      roughness: 0.32,
      metalness: 0.02,
    });
    stickerMaterials.set(color, mat);
  }
  return mat;
}

const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.005;

export const Cubie = memo(function Cubie({
  cubie,
  cubeMode = DEFAULT_CUBE_MODE,
}: CubieProps) {
  const groupRef = useRef<Object3D>(null);
  const stickerMeshesRef = useRef<Map<string, Object3D>>(new Map());

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const stickers = stickerMeshesRef.current;
    registerCubieVisual(cubie.id, group, stickers);
    return () => {
      unregisterCubieVisual(cubie.id, group);
    };
  }, [cubie.id, cubeMode]);

  if (cubeMode === 'mirror-gold') {
    const spec = getMirrorCubieSpec(cubie.id);
    const bodyGeo = getMirrorBodyGeometry(spec.bodySize);
    const mirrorGoldMaterial = getMirrorGoldMaterial();

    return (
      <group ref={groupRef} position={spec.homeCenter} castShadow receiveShadow>
        <mesh
          geometry={bodyGeo}
          material={mirrorBodyMaterial}
          castShadow
          receiveShadow
        />
        {spec.outerFaces.map((outerFace) => (
          <mesh
            key={outerFace.face}
            geometry={getMirrorTileGeometry(outerFace.tileSize)}
            material={mirrorGoldMaterial}
            position={outerFace.position}
            rotation={outerFace.rotation}
            castShadow
            receiveShadow
          />
        ))}
      </group>
    );
  }

  return (
    <group ref={groupRef} position={cubie.position} castShadow receiveShadow>
      <mesh
        geometry={cubieBoxGeometry}
        material={plasticMaterial}
        castShadow
        receiveShadow
      />
      {cubie.stickers.map((sticker: CubieSticker) => (
        <mesh
          key={sticker.color}
          ref={(mesh) => {
            if (mesh) {
              stickerMeshesRef.current.set(sticker.color, mesh);
            } else {
              stickerMeshesRef.current.delete(sticker.color);
            }
          }}
          geometry={stickerGeometry}
          material={getStickerMaterial(sticker.color)}
          position={[
            sticker.offset[0] * STICKER_OFFSET,
            sticker.offset[1] * STICKER_OFFSET,
            sticker.offset[2] * STICKER_OFFSET,
          ]}
          rotation={sticker.rotation}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
});
