import {
  BoxGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PMREMGenerator,
  Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { createBrushedMetalMaps } from './brushedMetalTexture';
import { MIRROR_GOLD_COLOR } from './mirrorCube';

const brushedMaps = createBrushedMetalMaps();

const mirrorGoldMaterial = new MeshPhysicalMaterial({
  color: MIRROR_GOLD_COLOR,
  map: brushedMaps.albedoMap,
  bumpMap: brushedMaps.bumpMap,
  bumpScale: 0.022,
  roughnessMap: brushedMaps.roughnessMap,
  clearcoatRoughnessMap: brushedMaps.roughnessMap,
  metalness: 0.84,
  roughness: 0.34,
  clearcoat: 0.45,
  clearcoatRoughness: 0.14,
  reflectivity: 1.0,
  envMapIntensity: 1.25,
});

export function getMirrorGoldMaterial(): MeshPhysicalMaterial {
  return mirrorGoldMaterial;
}

export function setMirrorGoldEnvMap(envMap: Texture | null): void {
  if (envMap !== null) {
    brushedMaps.albedoMap.needsUpdate = true;
    brushedMaps.bumpMap.needsUpdate = true;
    brushedMaps.roughnessMap.needsUpdate = true;
  }
  if (mirrorGoldMaterial.envMap !== envMap) {
    mirrorGoldMaterial.envMap = envMap;
    mirrorGoldMaterial.needsUpdate = true;
  }
}

export function setMirrorCubeColor(hex: string): void {
  mirrorGoldMaterial.color.set(hex);
}

interface StudioPanel {
  size: [number, number, number];
  position: [number, number, number];
  color: string;
}

const STUDIO_PANELS: readonly StudioPanel[] = [
  // Separated overhead studio strip panels to prevent flat top-face specular blowout
  { size: [11, 0.2, 3.0], position: [0, 8, -3.4], color: '#e8eef7' },
  { size: [11, 0.2, 2.6], position: [0, 8, 3.8], color: '#dce4f0' },
  // Front-right key panel
  { size: [7.5, 6.5, 0.2], position: [5.8, 2.8, 7.2], color: '#eef2f8' },
  // Front-left fill panel
  { size: [6.5, 6.0, 0.2], position: [-6.5, 2.2, 5.8], color: '#d4ddea' },
  // Back rim strip
  { size: [11, 4.5, 0.2], position: [0, 3.8, -8.2], color: '#ccd6e6' },
  // Bottom neutral bounce floor
  { size: [14, 0.2, 14], position: [0, -8, 0], color: '#555d6b' },
  // Dark contrast bands for crisp metallic facet edge separation
  { size: [0.2, 10, 6], position: [8, -1, -2], color: '#050608' },
  { size: [0.2, 10, 6], position: [-8, -1, -2], color: '#050608' },
];

export interface GoldEnvironmentResource {
  texture: Texture;
  dispose: () => void;
}

const rendererEnvCache = new WeakMap<
  WebGLRenderer,
  { restoreVersion: number; resource: GoldEnvironmentResource }
>();

export function getOrCreateGoldStudioEnvironment(
  renderer: WebGLRenderer,
  restoreVersion: number
): GoldEnvironmentResource | null {
  try {
    const ctx = renderer.getContext();
    if (!ctx || ctx.isContextLost()) {
      return null;
    }
  } catch {
    return null;
  }

  const cached = rendererEnvCache.get(renderer);
  if (cached && cached.restoreVersion === restoreVersion) {
    return cached.resource;
  }
  if (cached) {
    cached.resource.dispose();
    rendererEnvCache.delete(renderer);
  }

  const resource = createGoldStudioEnvironment(renderer);
  rendererEnvCache.set(renderer, { restoreVersion, resource });
  return resource;
}

export function disposeGoldStudioEnvironment(renderer: WebGLRenderer): void {
  const cached = rendererEnvCache.get(renderer);
  if (cached) {
    cached.resource.dispose();
    rendererEnvCache.delete(renderer);
  }
}

export function createGoldStudioEnvironment(
  renderer: WebGLRenderer
): GoldEnvironmentResource {
  const envScene = new Scene();
  envScene.background = new Color('#0e1014');

  const disposables: Array<{ dispose: () => void }> = [];

  for (const panel of STUDIO_PANELS) {
    const geometry = new BoxGeometry(...panel.size);
    const material = new MeshBasicMaterial({
      color: panel.color,
      toneMapped: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.position.set(...panel.position);
    envScene.add(mesh);
    disposables.push(geometry, material);
  }

  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const renderTarget = pmrem.fromScene(envScene, 0.025);

  for (const item of disposables) {
    item.dispose();
  }
  pmrem.dispose();

  return {
    texture: renderTarget.texture,
    dispose: () => {
      renderTarget.dispose();
    },
  };
}
