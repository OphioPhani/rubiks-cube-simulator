import type { CubieTransform } from './rotationEngine';

export const cubieTransforms = new Map<string, CubieTransform>();

export function syncTransforms(cubies: { id: string; position: [number, number, number] }[]): void {
  for (const cubie of cubies) {
    cubieTransforms.set(cubie.id, {
      position: cubie.position,
      rotation: [0, 0, 0],
    });
  }
}

export function clearTransforms(): void {
  cubieTransforms.clear();
}
