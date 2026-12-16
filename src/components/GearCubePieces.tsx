import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import {
  ExtrudeGeometry,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { BufferGeometry, Group, Shape } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  GEAR_CUBE_SPECS,
  registerGearCoreVisual,
  registerGearPieceVisual,
  unregisterGearCoreVisual,
  unregisterGearPieceVisual,
} from '../lib/gearCube';
import type { GearPieceKind, GearPieceSpec } from '../lib/gearCube';
import {
  CENTER_BODY_POINTS,
  CENTER_BRIDGE_OFFSETS,
  CENTER_TILE_POINTS,
  CORNER_BODY_POINTS,
  CORNER_TILE_POINTS,
  EDGE_BODY_POINTS,
  EDGE_PLANETARY_COG_POINTS,
  EDGE_TILE_POINTS,
  getGearStickerBasis,
  INNER_SPUR_RING_POINTS,
  pointsToRingShape,
  pointsToShape,
} from '../lib/gearCubeShapes';
import type { Point2D } from '../lib/gearCubeShapes';
import { subscribeInnerBodyColor } from '../lib/innerBodyTheme';

const Y_AXIS = new Vector3(0, 1, 0);
const CREASE_ANGLE_RAD = Math.PI / 5; // 36° keeps flat face parting seams sharp while smoothing curved bevels & teeth

const BLACK_HOUSING_MATERIAL = new MeshPhysicalMaterial({
  roughness: 0.26,
  metalness: 0.05,
  clearcoat: 0.72,
  clearcoatRoughness: 0.18,
  reflectivity: 0.85,
});

const CORE_SPHERE_MATERIAL = new MeshStandardMaterial({
  roughness: 0.56,
  metalness: 0.3,
});

const INNER_CORE_SHADOW_MATERIAL = new MeshStandardMaterial({
  roughness: 0.54,
  metalness: 0.32,
});

const MECHANISM_CHARCOAL_MATERIAL = new MeshStandardMaterial({
  roughness: 0.42,
  metalness: 0.45,
});

const MECHANISM_GUNMETAL_MATERIAL = new MeshStandardMaterial({
  roughness: 0.32,
  metalness: 0.68,
});

subscribeInnerBodyColor((color, palette) => {
  const isWhite = color === 'white';
  BLACK_HOUSING_MATERIAL.color.set(palette.gearHousing);
  BLACK_HOUSING_MATERIAL.metalness = isWhite ? 0.02 : 0.05;
  BLACK_HOUSING_MATERIAL.roughness = isWhite ? 0.24 : 0.26;
  BLACK_HOUSING_MATERIAL.clearcoat = isWhite ? 0.75 : 0.72;
  BLACK_HOUSING_MATERIAL.clearcoatRoughness = isWhite ? 0.16 : 0.18;

  CORE_SPHERE_MATERIAL.color.set(palette.gearCoreSphere);
  CORE_SPHERE_MATERIAL.metalness = isWhite ? 0.18 : 0.3;

  INNER_CORE_SHADOW_MATERIAL.color.set(palette.gearCoreShadow);
  INNER_CORE_SHADOW_MATERIAL.metalness = isWhite ? 0.18 : 0.32;

  MECHANISM_CHARCOAL_MATERIAL.color.set(palette.gearCharcoal);
  MECHANISM_CHARCOAL_MATERIAL.metalness = isWhite ? 0.22 : 0.45;

  MECHANISM_GUNMETAL_MATERIAL.color.set(palette.gearGunmetal);
  MECHANISM_GUNMETAL_MATERIAL.metalness = isWhite ? 0.32 : 0.68;
});

function createCreasedExtrudedShapeGeometry(
  shape: Shape,
  depth: number,
  bevelThickness: number,
  bevelSize: number,
  bevelSegments: number
): BufferGeometry {
  const raw = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelThickness > 0 && bevelSize > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 28,
  });
  return toCreasedNormals(raw, CREASE_ANGLE_RAD);
}

function createExtrudedGeometry(
  points: readonly Point2D[],
  depth: number,
  bevelThickness: number,
  bevelSize: number,
  bevelSegments: number
): BufferGeometry {
  return createCreasedExtrudedShapeGeometry(
    pointsToShape(points),
    depth,
    bevelThickness,
    bevelSize,
    bevelSegments
  );
}

function createPlanetaryCogGeometry(): BufferGeometry {
  const shape = pointsToShape(EDGE_PLANETARY_COG_POINTS);
  const raw = new ExtrudeGeometry(shape, {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 3,
    curveSegments: 28,
  });
  raw.translate(0, 0, -0.055);
  raw.rotateX(Math.PI * 0.5);
  return toCreasedNormals(raw, CREASE_ANGLE_RAD);
}

const INNER_SPUR_RING_GEO = createCreasedExtrudedShapeGeometry(
  pointsToRingShape(INNER_SPUR_RING_POINTS, 0.33),
  0.08,
  0.008,
  0.006,
  3
);

const EDGE_PLANETARY_COG_GEO = createPlanetaryCogGeometry();

const CORNER_MOLDED_SHELL_GEO = new RoundedBoxGeometry(0.66, 0.66, 0.66, 5, 0.075);

const EDGE_MOLDED_BRIDGE_GEOS: Record<'x' | 'y' | 'z', RoundedBoxGeometry> = {
  x: new RoundedBoxGeometry(0.78, 0.54, 0.54, 5, 0.068),
  y: new RoundedBoxGeometry(0.54, 0.78, 0.54, 5, 0.068),
  z: new RoundedBoxGeometry(0.54, 0.54, 0.78, 5, 0.068),
};

const H_BRIDGE_BAR_GEO = new RoundedBoxGeometry(0.11, 0.24, 0.14, 3, 0.018);

function getEdgeBridgeGeometry(homePosition: readonly [number, number, number]): RoundedBoxGeometry {
  if (homePosition[0] === 0) return EDGE_MOLDED_BRIDGE_GEOS.x;
  if (homePosition[1] === 0) return EDGE_MOLDED_BRIDGE_GEOS.y;
  return EDGE_MOLDED_BRIDGE_GEOS.z;
}

const PIECE_GEOMETRIES: Record<
  GearPieceKind,
  { body: BufferGeometry; tile: BufferGeometry }
> = {
  center: {
    body: createExtrudedGeometry(CENTER_BODY_POINTS, 0.36, 0.014, 0.011, 5),
    tile: createExtrudedGeometry(CENTER_TILE_POINTS, 0.036, 0.015, 0.012, 5),
  },
  edge: {
    body: createExtrudedGeometry(EDGE_BODY_POINTS, 0.36, 0.014, 0.011, 5),
    tile: createExtrudedGeometry(EDGE_TILE_POINTS, 0.034, 0.013, 0.01, 5),
  },
  corner: {
    body: createExtrudedGeometry(CORNER_BODY_POINTS, 0.36, 0.014, 0.011, 5),
    tile: createExtrudedGeometry(CORNER_TILE_POINTS, 0.034, 0.013, 0.01, 5),
  },
};

const GearPieceMesh = memo(function GearPieceMesh({ spec }: { spec: GearPieceSpec }) {
  const groupRef = useRef<Group>(null);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    registerGearPieceVisual(spec.id, group);
    return () => {
      unregisterGearPieceVisual(spec.id, group);
    };
  }, [spec.id]);

  const radialQuaternion = useMemo<Quaternion | null>(() => {
    if (spec.kind !== 'edge') return null;
    const dir = new Vector3(
      spec.homePosition[0],
      spec.homePosition[1],
      spec.homePosition[2]
    ).normalize();
    return new Quaternion().setFromUnitVectors(Y_AXIS, dir);
  }, [spec.kind, spec.homePosition]);

  const centerAxleQuaternion = useMemo<Quaternion | null>(() => {
    if (spec.kind !== 'center') return null;
    const n = new Vector3(
      spec.homePosition[0],
      spec.homePosition[1],
      spec.homePosition[2]
    ).normalize();
    return new Quaternion().setFromUnitVectors(Y_AXIS, n);
  }, [spec.kind, spec.homePosition]);

  const stickerBases = useMemo(
    () =>
      spec.stickers.map((sticker) =>
        getGearStickerBasis(spec.kind, spec.homePosition, sticker.normal)
      ),
    [spec.kind, spec.homePosition, spec.stickers]
  );

  const pair = PIECE_GEOMETRIES[spec.kind];
  const tileOffsetZ = spec.kind === 'center' ? 0.442 : 0.444;

  return (
    <group ref={groupRef}>
      {/* Injection-molded rounded outer shells & internal hardware hubs */}
      {spec.kind === 'corner' && (
        <mesh
          position={[
            spec.homePosition[0] * 0.11,
            spec.homePosition[1] * 0.11,
            spec.homePosition[2] * 0.11,
          ]}
          geometry={CORNER_MOLDED_SHELL_GEO}
          material={BLACK_HOUSING_MATERIAL}
          castShadow
          receiveShadow
        />
      )}

      {spec.kind === 'edge' && radialQuaternion && (
        <group>
          <mesh
            position={[
              spec.homePosition[0] * 0.17,
              spec.homePosition[1] * 0.17,
              spec.homePosition[2] * 0.17,
            ]}
            geometry={getEdgeBridgeGeometry(spec.homePosition)}
            material={BLACK_HOUSING_MATERIAL}
            castShadow
            receiveShadow
          />
          <group quaternion={radialQuaternion}>
            <mesh material={BLACK_HOUSING_MATERIAL} castShadow receiveShadow>
              <cylinderGeometry args={[0.37, 0.37, 0.7, 32]} />
            </mesh>
            {/* 12-tooth gunmetal planetary cog coaxial on edge radial shaft */}
            <mesh
              position={[0, 0.11, 0]}
              geometry={EDGE_PLANETARY_COG_GEO}
              material={MECHANISM_GUNMETAL_MATERIAL}
              castShadow
              receiveShadow
            />
            {/* Stepped charcoal bearing collar */}
            <mesh
              position={[0, 0.21, 0]}
              material={MECHANISM_CHARCOAL_MATERIAL}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[0.31, 0.35, 0.12, 28]} />
            </mesh>
            {/* Radial axle boss cap */}
            <mesh
              position={[0, 0.29, 0]}
              material={MECHANISM_GUNMETAL_MATERIAL}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[0.14, 0.16, 0.08, 24]} />
            </mesh>
          </group>
        </group>
      )}

      {spec.kind === 'center' && centerAxleQuaternion && (
        <group quaternion={centerAxleQuaternion}>
          <mesh material={INNER_CORE_SHADOW_MATERIAL} castShadow receiveShadow>
            <cylinderGeometry args={[0.33, 0.33, 0.72, 32]} />
          </mesh>
        </group>
      )}

      {/* Grounded housings, phase-locked internal gears, and beveled colored panels */}
      {spec.stickers.map((sticker, index) => {
        const basis = stickerBases[index];
        return (
          <group key={sticker.face} rotation={basis.euler}>
            {/* Center recessed mechanical assembly: 16-tooth phase-locked spur ring + track + H-bridge yokes */}
            {spec.kind === 'center' && (
              <>
                <mesh
                  position={[0, 0, 0.24]}
                  geometry={INNER_SPUR_RING_GEO}
                  material={MECHANISM_GUNMETAL_MATERIAL}
                  castShadow
                  receiveShadow
                />
                <mesh
                  position={[0, 0, 0.33]}
                  material={MECHANISM_CHARCOAL_MATERIAL}
                  castShadow
                  receiveShadow
                >
                  <torusGeometry args={[0.45, 0.032, 16, 48]} />
                </mesh>
                {CENTER_BRIDGE_OFFSETS.map(([lx, ly], lugIdx) => {
                  const radialAngle = Math.atan2(ly, lx);
                  return (
                    <group
                      key={lugIdx}
                      position={[lx, ly, 0.35]}
                      rotation={[0, 0, radialAngle]}
                    >
                      <mesh
                        geometry={H_BRIDGE_BAR_GEO}
                        material={MECHANISM_CHARCOAL_MATERIAL}
                        castShadow
                        receiveShadow
                      />
                      <mesh
                        position={[0, 0, 0.04]}
                        rotation={[Math.PI * 0.5, 0, 0]}
                        material={MECHANISM_GUNMETAL_MATERIAL}
                        castShadow
                        receiveShadow
                      >
                        <cylinderGeometry args={[0.042, 0.042, 0.09, 16]} />
                      </mesh>
                      <mesh
                        position={[-0.055, 0, -0.01]}
                        material={INNER_CORE_SHADOW_MATERIAL}
                        castShadow
                        receiveShadow
                      >
                        <boxGeometry args={[0.16, 0.09, 0.12]} />
                      </mesh>
                    </group>
                  );
                })}
              </>
            )}

            {/* Corner recessed diagonal pinion boss inside pocket */}
            {spec.kind === 'corner' && (
              <group>
                <mesh
                  position={[0.21, 0.21, 0.3]}
                  rotation={[Math.PI * 0.5, 0, 0]}
                  material={MECHANISM_GUNMETAL_MATERIAL}
                  castShadow
                  receiveShadow
                >
                  <cylinderGeometry args={[0.105, 0.115, 0.12, 20]} />
                </mesh>
                <mesh
                  position={[0.21, 0.21, 0.355]}
                  rotation={[Math.PI * 0.5, 0, 0]}
                  material={MECHANISM_CHARCOAL_MATERIAL}
                  castShadow
                  receiveShadow
                >
                  <cylinderGeometry args={[0.055, 0.055, 0.06, 16]} />
                </mesh>
              </group>
            )}

            {/* Molded ABS/PC outer housing grounded deep inside the piece core */}
            <mesh
              position={[0, 0, 0.08]}
              geometry={pair.body}
              material={BLACK_HOUSING_MATERIAL}
              castShadow
              receiveShadow
            />

            {/* Colored sculpted gear panel proud of molded housing frame */}
            <mesh
              position={[0, 0, tileOffsetZ]}
              geometry={pair.tile}
              castShadow
              receiveShadow
            >
              <meshPhysicalMaterial
                color={sticker.color}
                roughness={0.2}
                metalness={0.02}
                clearcoat={0.78}
                clearcoatRoughness={0.12}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
});

export const GearCubePieces = memo(function GearCubePieces() {
  const coreGroupRef = useRef<Group>(null);

  useLayoutEffect(() => {
    const core = coreGroupRef.current;
    if (!core) return;
    registerGearCoreVisual(core);
    return () => {
      unregisterGearCoreVisual(core);
    };
  }, []);

  return (
    <group>
      {/* Central spider core sphere + 3 orthogonal stepped carrier track rings */}
      <group ref={coreGroupRef}>
        <mesh material={CORE_SPHERE_MATERIAL}>
          <sphereGeometry args={[0.93, 36, 36]} />
        </mesh>
        <mesh material={MECHANISM_CHARCOAL_MATERIAL}>
          <torusGeometry args={[0.97, 0.05, 16, 64]} />
        </mesh>
        <mesh rotation={[Math.PI * 0.5, 0, 0]} material={MECHANISM_CHARCOAL_MATERIAL}>
          <torusGeometry args={[0.97, 0.05, 16, 64]} />
        </mesh>
        <mesh rotation={[0, Math.PI * 0.5, 0]} material={MECHANISM_CHARCOAL_MATERIAL}>
          <torusGeometry args={[0.97, 0.05, 16, 64]} />
        </mesh>
      </group>
      {GEAR_CUBE_SPECS.map((spec) => (
        <GearPieceMesh key={spec.id} spec={spec} />
      ))}
    </group>
  );
});
