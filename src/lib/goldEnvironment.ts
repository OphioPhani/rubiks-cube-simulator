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
import { MIRROR_GOLD_COLOR } from './mirrorCube';

const mirrorGoldMaterial = new MeshPhysicalMaterial({
  color: MIRROR_GOLD_COLOR,
  metalness: 0.86,
  roughness: 0.13,
  clearcoat: 1.0,
  clearcoatRoughness: 0.05,
  reflectivity: 1.0,
  envMapIntensity: 1.65,
});

export function getMirrorGoldMaterial(): MeshPhysicalMaterial {
  return mirrorGoldMaterial;
}

export function setMirrorGoldEnvMap(envMap: Texture | null): void {
  if (mirrorGoldMaterial.envMap !== envMap) {
    mirrorGoldMaterial.envMap = envMap;
    mirrorGoldMaterial.needsUpdate = true;
  }
}

interface StudioPanel {
  size: [number, number, number];
  position: [number, number, number];
  color: string;
}

const STUDIO_PANELS: readonly StudioPanel[] = [
  // Overhead bright warm cream softbox
  { size: [14, 0.2, 14], position: [0, 8, 0], color: '#fffcf0' },
  // Front-right high-intensity key panel
  { size: [8, 8, 0.2], position: [5.5, 3, 7], color: '#ffedb8' },
  // Front-left fill panel
  { size: [7, 7, 0.2], position: [-6.5, 2, 5.5], color: '#fff4d6' },
  // Back warm gold rim strip
  { size: [12, 5, 0.2], position: [0, 4, -8], color: '#ffd466' },
  // Bottom warm gold bounce floor
  { size: [14, 0.2, 14], position: [0, -8, 0], color: '#7a5712' },
  // Dark contrast bands for crisp metallic facet edge separation
  { size: [0.2, 10, 6], position: [8, -1, -2], color: '#050402' },
  { size: [0.2, 10, 6], position: [-8, -1, -2], color: '#050402' },
];

export interface GoldEnvironmentResource {
  texture: Texture;
  dispose: () => void;
}

export function createGoldStudioEnvironment(
  renderer: WebGLRenderer
): GoldEnvironmentResource {
  const envScene = new Scene();
  envScene.background = new Color('#120e07');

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
