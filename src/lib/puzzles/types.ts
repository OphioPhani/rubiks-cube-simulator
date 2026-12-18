export type GenericPuzzleMode =
  | 'pocket-2x2'
  | 'rubik-4x4'
  | 'rubik-5x5'
  | 'mastermorphix'
  | 'skewb'
  | 'helicopter';

export type Vec3 = [number, number, number];
export type QuatTuple = [number, number, number, number];

export interface PolygonFace {
  vertices: Vec3[];
  normal: Vec3;
  color?: string;
}

export interface RoundedBoxSticker {
  normal: Vec3;
  u: Vec3;
  v: Vec3;
  width: number;
  height: number;
  offset: number;
  cornerRadius: number;
  color: string;
}

export interface PolyhedronPillowConfig {
  homePos: Vec3;
  subdivisions: number;
  strength: number;
  maxRadius: number;
  clampRadius: number;
}

export type PieceBodyPrimitive =
  | {
      kind: 'rounded-box';
      size: Vec3;
      radius: number;
      segments?: number;
      stickers: RoundedBoxSticker[];
    }
  | {
      kind: 'convex-polyhedron';
      bodyFaces: PolygonFace[];
      stickerFaces: Array<
        PolygonFace & {
          color: string;
          extrudeDepth?: number;
          bevelThickness?: number;
        }
      >;
      pillow?: PolyhedronPillowConfig;
    };

export interface TwistyPieceSpec {
  id: string;
  kind: string;
  homePos: Vec3;
  body: PieceBodyPrimitive;
}

export interface TwistyPieceState {
  id: string;
  position: Vec3;
  quat: QuatTuple;
}

export interface TwistyMove {
  id: string;
  notation: string;
  axis: Vec3;
  angle: number;
  layerGroup: string;
  inverseId: string;
  turns?: number;
  order?: number;
  durationMultiplier?: number;
}

export interface TwistyPose {
  position: Vec3;
  quaternion: QuatTuple;
}

export interface TwistyAnimationController {
  readonly isDone: boolean;
  readonly progress: number;
  readonly currentAngle: number;
  update(dt: number, options?: { speed?: number; duration?: number }): boolean;
  getPoses(): Map<string, TwistyPose>;
  getResult(): TwistyPieceState[];
}

export interface TwistyNavigationStep {
  move: TwistyMove;
  segmentIndex: number;
  completedAfter: number;
}

export interface TwistyPuzzleDefinition {
  id: GenericPuzzleMode;
  label: string;
  shortTag: string;
  panelMeta: string;
  hudTitle: string;
  hudTitleCompact: string;
  solvedStatusLine: string;
  scrambledStatusLine: string;
  readyStatusDetail: string;
  coreRadius: number;
  scrambleLength: number;
  pieces: readonly TwistyPieceSpec[];
  pieceMap: ReadonlyMap<string, TwistyPieceSpec>;
  moves: readonly TwistyMove[];
  moveMap: ReadonlyMap<string, TwistyMove>;
  scrambleMoveIds: readonly string[];
  isPieceAffected: (piece: TwistyPieceState, move: TwistyMove) => boolean;
  canApplyMove?: (
    pieces: readonly TwistyPieceState[],
    move: TwistyMove
  ) => boolean;
  isSolved?: (pieces: readonly TwistyPieceState[]) => boolean;
  generateScramble?: (
    length?: number,
    rng?: () => number
  ) => TwistyMove[];
}
