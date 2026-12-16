import { Quaternion, Vector3, type Object3D } from 'three';
import { CUBIE_SIZE, type CubieSticker } from './cube';
import {
  computeMirrorCubieWorldPose,
  DEFAULT_CUBE_MODE,
  type CubeMode,
} from './mirrorCube';
import type { CubieTransform } from './rotationEngine';

const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.005;
const ZERO_ROTATION: readonly [number, number, number] = [0, 0, 0];
const scratchMirrorPos = new Vector3();
const scratchMirrorQuat = new Quaternion();

let activeCubeMode: CubeMode = DEFAULT_CUBE_MODE;

export function getTransformCubeMode(): CubeMode {
  return activeCubeMode;
}

export function setTransformCubeMode(mode: CubeMode): void {
  if (activeCubeMode === mode) return;
  activeCubeMode = mode;
  applyAllCubieVisuals();
}

export interface CubieVisualBinding {
  group: Object3D;
  stickers: Map<string, Object3D>;
  appliedStickerVersion: number;
}

export const cubieTransforms = new Map<string, CubieTransform>();
export const cubieStickerStates = new Map<string, CubieSticker[]>();
const cubieVisualBindings = new Map<string, CubieVisualBinding>();

let stickerStateVersion = 0;

export function getStickerStateVersion(): number {
  return stickerStateVersion;
}

export function applyCubieVisual(id: string): void {
  const binding = cubieVisualBindings.get(id);
  if (!binding) return;

  const transform = cubieTransforms.get(id);

  if (activeCubeMode === 'mirror-gold') {
    const stickers = cubieStickerStates.get(id);
    computeMirrorCubieWorldPose(
      id,
      stickers,
      transform?.rotation ?? ZERO_ROTATION,
      scratchMirrorPos,
      scratchMirrorQuat
    );
    binding.group.position.copy(scratchMirrorPos);
    binding.group.quaternion.copy(scratchMirrorQuat);
    binding.appliedStickerVersion = stickerStateVersion;
    return;
  }

  if (transform) {
    binding.group.position.set(
      transform.position[0],
      transform.position[1],
      transform.position[2]
    );
    binding.group.rotation.set(
      transform.rotation[0],
      transform.rotation[1],
      transform.rotation[2]
    );
  }

  if (binding.appliedStickerVersion !== stickerStateVersion) {
    const stickers = cubieStickerStates.get(id);
    if (stickers) {
      for (const sticker of stickers) {
        const mesh = binding.stickers.get(sticker.color);
        if (!mesh) continue;
        mesh.position.set(
          sticker.offset[0] * STICKER_OFFSET,
          sticker.offset[1] * STICKER_OFFSET,
          sticker.offset[2] * STICKER_OFFSET
        );
        mesh.rotation.set(
          sticker.rotation[0],
          sticker.rotation[1],
          sticker.rotation[2]
        );
      }
    }
    binding.appliedStickerVersion = stickerStateVersion;
  }
}

export function applyAllCubieVisuals(): void {
  for (const id of cubieVisualBindings.keys()) {
    applyCubieVisual(id);
  }
}

export function registerCubieVisual(
  id: string,
  group: Object3D,
  stickers: Map<string, Object3D>
): void {
  cubieVisualBindings.set(id, {
    group,
    stickers,
    appliedStickerVersion: -1,
  });
  applyCubieVisual(id);
}

export function unregisterCubieVisual(id: string, group: Object3D): void {
  const existing = cubieVisualBindings.get(id);
  if (existing && existing.group === group) {
    cubieVisualBindings.delete(id);
  }
}

export function syncTransforms(
  cubies: {
    id: string;
    position: [number, number, number];
    stickers?: CubieSticker[];
  }[]
): void {
  let updatedStickers = false;
  for (const cubie of cubies) {
    cubieTransforms.set(cubie.id, {
      position: [...cubie.position] as [number, number, number],
      rotation: [0, 0, 0],
    });
    if (cubie.stickers) {
      cubieStickerStates.set(cubie.id, cubie.stickers);
      updatedStickers = true;
    }
  }
  if (updatedStickers) {
    stickerStateVersion += 1;
  }
  applyAllCubieVisuals();
}

export function clearTransforms(): void {
  cubieTransforms.clear();
  cubieStickerStates.clear();
}
