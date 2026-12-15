import { memo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, MeshStandardMaterial, Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Cubie as CubieType, CubieSticker } from '../lib/cube';
import { CUBIE_SIZE, PLASTIC_COLOR, STICKER_SIZE, STICKER_THICKNESS } from '../lib/cube';
import { cubieTransforms } from '../lib/transformStore';

interface CubieProps {
  cubie: CubieType;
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
  color: PLASTIC_COLOR,
  roughness: 0.4,
  metalness: 0.08,
});

const stickerMaterials = new Map<string, MeshStandardMaterial>();

function getStickerMaterial(color: string): MeshStandardMaterial {
  let mat = stickerMaterials.get(color);
  if (!mat) {
    mat = new MeshStandardMaterial({
      color,
      roughness: 0.25,
      metalness: 0.04,
    });
    stickerMaterials.set(color, mat);
  }
  return mat;
}

const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.005;

export const Cubie = memo(function Cubie({ cubie }: CubieProps) {
  const groupRef = useRef<Object3D>(null);

  useFrame(() => {
    const transform = cubieTransforms.get(cubie.id);
    const group = groupRef.current;
    if (!transform || !group) return;
    group.position.set(
      transform.position[0],
      transform.position[1],
      transform.position[2]
    );
    group.rotation.set(
      transform.rotation[0],
      transform.rotation[1],
      transform.rotation[2]
    );
  });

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
