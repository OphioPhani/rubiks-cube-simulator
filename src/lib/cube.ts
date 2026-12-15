export type Face = 'U' | 'D' | 'F' | 'B' | 'L' | 'R';
export type Coord = -1 | 0 | 1;
export type Position = [Coord, Coord, Coord];

export interface CubieSticker {
  face: Face;
  color: string;
  normal: [number, number, number];
  rotation: [number, number, number];
  offset: [number, number, number];
}

export interface Cubie {
  id: string;
  position: Position;
  stickers: CubieSticker[];
}

export const FACE_COLORS: Record<Face, string> = {
  U: '#ffffff',
  D: '#ffd500',
  F: '#009b48',
  B: '#0051ba',
  R: '#c41e3a',
  L: '#ff5800',
};

export const FACE_NORMALS: Record<Face, [number, number, number]> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
  R: [1, 0, 0],
  L: [-1, 0, 0],
};

export const FACE_ROTATIONS: Record<Face, [number, number, number]> = {
  U: [-Math.PI / 2, 0, 0],
  D: [Math.PI / 2, 0, 0],
  F: [0, 0, 0],
  B: [0, Math.PI, 0],
  R: [0, Math.PI / 2, 0],
  L: [0, -Math.PI / 2, 0],
};

export const PLASTIC_COLOR = '#161618';
export const CUBIE_SIZE = 0.94;
export const STICKER_SIZE = 0.72;
export const STICKER_THICKNESS = 0.03;
export const GRID_SIZE = 1;

const COORDS: Coord[] = [-1, 0, 1];
const FACES: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];

function isOnLayer(face: Face, x: Coord, y: Coord, z: Coord): boolean {
  switch (face) {
    case 'U':
      return y === 1;
    case 'D':
      return y === -1;
    case 'F':
      return z === 1;
    case 'B':
      return z === -1;
    case 'R':
      return x === 1;
    case 'L':
      return x === -1;
  }
}

export function createSolvedCube(): Cubie[] {
  const cubies: Cubie[] = [];

  for (const x of COORDS) {
    for (const y of COORDS) {
      for (const z of COORDS) {
        const position: Position = [x, y, z];
        const stickers: CubieSticker[] = [];

        for (const face of FACES) {
          if (!isOnLayer(face, x, y, z)) continue;

          const normal = FACE_NORMALS[face];
          stickers.push({
            face,
            color: FACE_COLORS[face],
            normal,
            rotation: FACE_ROTATIONS[face],
            offset: [normal[0], normal[1], normal[2]],
          });
        }

        cubies.push({
          id: `${x},${y},${z}`,
          position,
          stickers,
        });
      }
    }
  }

  return cubies;
}

export function getCubeStateText(cubies: Cubie[]): string {
  const solved = cubies.every((cubie) =>
    cubie.stickers.every((sticker) => sticker.color === FACE_COLORS[sticker.face])
  );
  return solved ? 'Solved' : 'Scrambled';
}
