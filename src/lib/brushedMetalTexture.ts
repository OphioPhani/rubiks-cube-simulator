import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type ColorSpace,
} from 'three';

const TEXTURE_SIZE = 512;

export interface BrushedMetalMaps {
  albedoMap: DataTexture;
  bumpMap: DataTexture;
  roughnessMap: DataTexture;
}

function hashUnit(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967295;
}

function configureTexture(
  data: Uint8Array,
  colorSpace: ColorSpace
): DataTexture {
  const texture = new DataTexture(
    data,
    TEXTURE_SIZE,
    TEXTURE_SIZE,
    RGBAFormat,
    UnsignedByteType
  );
  texture.colorSpace = colorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1.0, 1.35);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates seamless 512x512 linear brushed metal maps (albedo, bump, roughness)
 * with multi-scale directional horizontal streaks that remain sharp across mip levels.
 */
export function createBrushedMetalMaps(): BrushedMetalMaps {
  const size = TEXTURE_SIZE;
  const pixelCount = size * size;
  const albedoData = new Uint8Array(pixelCount * 4);
  const bumpData = new Uint8Array(pixelCount * 4);
  const roughnessData = new Uint8Array(pixelCount * 4);

  const rowBase = new Float32Array(size);
  const rowAmp = new Float32Array(size);
  const rowPhase1 = new Float32Array(size);
  const rowPhase2 = new Float32Array(size);
  const rowPhase3 = new Float32Array(size);

  // Smooth multi-scale periodic ribbon helper across Y so top/bottom seams wrap too
  const band11 = new Float32Array(size);
  const band5 = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    const idx11 = Math.floor(y / 11);
    const idx5 = Math.floor(y / 5);
    const next11 = (idx11 + 1) % Math.ceil(size / 11);
    const next5 = (idx5 + 1) % Math.ceil(size / 5);
    const f11 = (y % 11) / 11;
    const f5 = (y % 5) / 5;
    const s11 = f11 * f11 * (3 - 2 * f11);
    const s5 = f5 * f5 * (3 - 2 * f5);
    band11[y] = hashUnit(idx11 * 193 + 11) * (1 - s11) + hashUnit(next11 * 193 + 11) * s11;
    band5[y] = hashUnit(idx5 * 149 + 7) * (1 - s5) + hashUnit(next5 * 149 + 7) * s5;
  }

  for (let y = 0; y < size; y++) {
    const r1px = hashUnit(y * 17 + 1);
    const r2px = hashUnit((y >> 1) * 43 + 3);
    const rAmp = hashUnit(y * 31 + 7);

    // Combine 1px hairline + 2px fine streak + 5px medium ribbon + 11px satin sheen
    const combined =
      0.24 * r1px +
      0.28 * r2px +
      0.28 * band5[y] +
      0.2 * band11[y];

    // Push contrast slightly away from flat 0.5 mid-gray for crisp brush definition
    const shaped = 0.5 + (combined - 0.5) * 1.45;
    rowBase[y] = Math.max(0, Math.min(1, shaped));
    rowAmp[y] = 0.4 + 0.6 * rAmp;
    rowPhase1[y] = hashUnit(y * 53 + 13) * Math.PI * 2;
    rowPhase2[y] = hashUnit(y * 79 + 29) * Math.PI * 2;
    rowPhase3[y] = hashUnit(y * 101 + 37) * Math.PI * 2;
  }

  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const base = rowBase[y];
    const amp = rowAmp[y];
    const p1 = rowPhase1[y];
    const p2 = rowPhase2[y];
    const p3 = rowPhase3[y];

    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;

      // Seamless periodic harmonics along X so left/right edges tile cleanly
      const harmonic =
        0.48 * Math.sin(u + p1) +
        0.3 * Math.sin(2 * u + p2) +
        0.22 * Math.sin(3 * u + p3) +
        0.14 * Math.sin(4 * u + p1 * 1.3);

      const raw = base * 0.74 + (0.5 + 0.5 * (harmonic / 1.14)) * 0.26 * amp;
      const grain = Math.max(0, Math.min(1, raw));

      // Albedo [168..255]: bright mean (~218) preserves all 10 hues while showing crisp streaks
      const albedoByte = Math.round(168 + grain * 87);
      // Bump [15..245]: well-defined linear micro-ridges
      const bumpByte = Math.round(15 + grain * 230);
      // Roughness [95..255]: glossy ridges (95) vs satin grooves (255)
      const roughByte = Math.round(255 - grain * 160);

      const idx = (y * size + x) * 4;

      albedoData[idx] = albedoByte;
      albedoData[idx + 1] = albedoByte;
      albedoData[idx + 2] = albedoByte;
      albedoData[idx + 3] = 255;

      bumpData[idx] = bumpByte;
      bumpData[idx + 1] = bumpByte;
      bumpData[idx + 2] = bumpByte;
      bumpData[idx + 3] = 255;

      roughnessData[idx] = roughByte;
      roughnessData[idx + 1] = roughByte;
      roughnessData[idx + 2] = roughByte;
      roughnessData[idx + 3] = 255;
    }
  }

  return {
    albedoMap: configureTexture(albedoData, SRGBColorSpace),
    bumpMap: configureTexture(bumpData, NoColorSpace),
    roughnessMap: configureTexture(roughnessData, NoColorSpace),
  };
}
