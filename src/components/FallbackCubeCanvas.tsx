import { useEffect, useRef, type RefObject } from 'react';
import { Euler, PerspectiveCamera, Quaternion, Spherical, Vector3 } from 'three';
import { CUBIE_SIZE, STICKER_SIZE } from '../lib/cube';
import type { CubieState } from '../lib/cubeState';
import {
  GEAR_SPACING,
  gearPoses,
  getGearPieceSpec,
  type GearAnimationController,
  type GearPieceState,
} from '../lib/gearCube';
import {
  CENTER_BRIDGE_OFFSETS,
  CENTER_CARRIER_RING_POINTS,
  CORNER_PINION_HUB_POINTS,
  getGearContoursForKind,
  getGearStickerBasis,
  INNER_SPUR_RING_POINTS,
  type Point2D,
} from '../lib/gearCubeShapes';
import {
  DEFAULT_INNER_BODY_COLOR,
  getInnerBodyPalette,
} from '../lib/innerBodyTheme';
import {
  getPyraminxPieceSpec,
  pyraminxPoses,
  type PyraminxAnimationController,
  type PyraminxPieceState,
} from '../lib/masterPyraminx';
import {
  computeMirrorCubieWorldPose,
  DEFAULT_CUBE_MODE,
  DEFAULT_MIRROR_COLOR_ID,
  getMirrorColorOption,
  getMirrorCubieSpec,
  MIRROR_TILE_OFFSET_EXTRA,
  MIRROR_TILE_THICKNESS,
  type CubeMode,
  type MirrorColorId,
} from '../lib/mirrorCube';
import {
  getCubeOrientation,
  updateCubeOrientation,
  type RawCubeOrientationInput,
} from '../lib/orientationStore';
import type { AnimationController } from '../lib/rotationEngine';
import {
  twistyPoses,
  type TwistyAnimationController,
  type TwistyPieceState,
} from '../lib/puzzles/genericEngine';
import { subdivideFaceWithPillow } from '../lib/puzzles/polyhedron';
import {
  getTwistyPuzzleDefinition,
  isGenericPuzzleMode,
} from '../lib/puzzles/registry';
import type {
  PolygonFace,
  TwistyPieceSpec,
} from '../lib/puzzles/types';
import { cubieTransforms } from '../lib/transformStore';

interface FallbackCubeCanvasProps {
  cubiesRef: RefObject<CubieState[]>;
  controllerRef: RefObject<AnimationController | null>;
  pyraminxPiecesRef?: RefObject<PyraminxPieceState[]>;
  pyraminxControllerRef?: RefObject<PyraminxAnimationController | null>;
  gearPiecesRef?: RefObject<GearPieceState[]>;
  gearControllerRef?: RefObject<GearAnimationController | null>;
  twistyPiecesRef?: RefObject<TwistyPieceState[]>;
  twistyControllerRef?: RefObject<TwistyAnimationController | null>;
  speedRef: RefObject<number>;
  dynamicSpeedRef: RefObject<boolean>;
  resetSignalRef: RefObject<number>;
  cubeMode?: CubeMode;
  mirrorColor?: MirrorColorId;
  onControllerFinished: () => void;
  onPyraminxControllerFinished?: () => void;
  onGearControllerFinished?: () => void;
  onTwistyControllerFinished?: () => void;
}

const DEFAULT_CAMERA_POSITION: [number, number, number] = [4.9, 3.6, 7.9];
const DEFAULT_CAMERA_TARGET: [number, number, number] = [0, 0, 0];
const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;
const MIN_DISTANCE = 5.0;
const MAX_DISTANCE = 15.5;
const MIN_PHI = 0.08;
const MAX_PHI = Math.PI - 0.08;
const ROTATE_SPEED = 0.65;

const BOX_FACES: Array<{
  normal: [number, number, number];
  u: [number, number, number];
  v: [number, number, number];
}> = [
  { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  { normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
];

const RING_SPECS = [
  {
    axis: 'X' as const,
    radius: 2.72,
    rotation: [0, Math.PI / 2, 0] as const,
    labelPos: [3.24, 0, 0] as const,
    stemStart: [2.81, 0, 0] as const,
    stemEnd: [3.08, 0, 0] as const,
  },
  {
    axis: 'Y' as const,
    radius: 2.82,
    rotation: [-Math.PI / 2, 0, 0] as const,
    labelPos: [0, 3.24, 0] as const,
    stemStart: [0, 2.91, 0] as const,
    stemEnd: [0, 3.08, 0] as const,
  },
  {
    axis: 'Z' as const,
    radius: 2.92,
    rotation: [0, 0, 0] as const,
    labelPos: [0, 0, 3.24] as const,
    stemStart: [0, 0, 3.01] as const,
    stemEnd: [0, 0, 3.08] as const,
  },
];

function getBasisForNormal(normal: [number, number, number]): {
  u: [number, number, number];
  v: [number, number, number];
} {
  const [nx, ny, nz] = normal;
  if (Math.abs(ny) > 0.5) {
    return { u: [1, 0, 0], v: [0, 0, ny > 0 ? -1 : 1] };
  }
  if (Math.abs(nx) > 0.5) {
    return { u: [0, 0, nx > 0 ? -1 : 1], v: [0, 1, 0] };
  }
  return { u: [nz > 0 ? 1 : -1, 0, 0], v: [0, 1, 0] };
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 255,
    Number.isFinite(g) ? g : 255,
    Number.isFinite(b) ? b : 255,
  ];
}

const shadedColorCache = new Map<string, string>();
function getShadedHex(hex: string, factor: number): string {
  const bucket = Math.round(factor * 24) / 24;
  const key = `${hex}:${bucket}`;
  const cached = shadedColorCache.get(key);
  if (cached) return cached;

  const [r, g, b] = parseHexColor(hex);
  const clamped = Math.max(0.35, Math.min(1.08, bucket));
  const sr = Math.min(255, Math.round(r * clamped));
  const sg = Math.min(255, Math.round(g * clamped));
  const sb = Math.min(255, Math.round(b * clamped));
  const result = `rgb(${sr},${sg},${sb})`;
  shadedColorCache.set(key, result);
  return result;
}

function getMetallicShadedColor(
  hex: string,
  diffuse: number,
  specular: number
): string {
  const [baseR, baseG, baseB] = parseHexColor(hex);
  const diff = Math.max(0.32, Math.min(1.05, diffuse));
  const spec = Math.max(0, Math.min(0.65, specular));
  const r = Math.min(255, Math.round(baseR * diff + (255 - baseR * diff) * spec));
  const g = Math.min(255, Math.round(baseG * diff + (250 - baseG * diff) * spec));
  const b = Math.min(255, Math.round(baseB * diff + (240 - baseB * diff) * spec));
  return `rgb(${r},${g},${b})`;
}

const swPolyFaceCache = new WeakMap<
  TwistyPieceSpec,
  {
    bodyFaces: readonly PolygonFace[];
    stickerFaces: ReadonlyArray<PolygonFace & { color: string }>;
    isPillowed: boolean;
  }
>();

function getSwPolyFaces(spec: TwistyPieceSpec): {
  bodyFaces: readonly PolygonFace[];
  stickerFaces: ReadonlyArray<PolygonFace & { color: string }>;
  isPillowed: boolean;
} {
  let cached = swPolyFaceCache.get(spec);
  if (cached) return cached;
  if (spec.body.kind !== 'convex-polyhedron') {
    throw new Error(`Expected convex-polyhedron for ${spec.id}`);
  }
  const { bodyFaces, stickerFaces, pillow } = spec.body;
  if (!pillow) {
    cached = { bodyFaces, stickerFaces, isPillowed: false };
    swPolyFaceCache.set(spec, cached);
    return cached;
  }

  const subBody = bodyFaces.flatMap((face) =>
    subdivideFaceWithPillow(
      face,
      pillow.homePos,
      2,
      pillow.strength,
      pillow.maxRadius,
      pillow.clampRadius,
      0
    )
  );
  const subStickers = stickerFaces.flatMap((sf) =>
    subdivideFaceWithPillow(
      sf,
      pillow.homePos,
      2,
      pillow.strength,
      pillow.maxRadius,
      pillow.clampRadius,
      0.016
    ).map((tri) => ({ ...tri, color: sf.color }))
  );
  cached = { bodyFaces: subBody, stickerFaces: subStickers, isPillowed: true };
  swPolyFaceCache.set(spec, cached);
  return cached;
}

export function FallbackCubeCanvas({
  cubiesRef,
  controllerRef,
  pyraminxPiecesRef,
  pyraminxControllerRef,
  gearPiecesRef,
  gearControllerRef,
  twistyPiecesRef,
  twistyControllerRef,
  speedRef,
  dynamicSpeedRef,
  resetSignalRef,
  cubeMode = DEFAULT_CUBE_MODE,
  mirrorColor = DEFAULT_MIRROR_COLOR_ID,
  onControllerFinished,
  onPyraminxControllerFinished,
  onGearControllerFinished,
  onTwistyControllerFinished,
}: FallbackCubeCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onFinishedRef = useRef(onControllerFinished);
  const onPyraminxFinishedRef = useRef(onPyraminxControllerFinished);
  const onGearFinishedRef = useRef(onGearControllerFinished);
  const onTwistyFinishedRef = useRef(onTwistyControllerFinished);
  const cubeModeRef = useRef<CubeMode>(cubeMode);
  const mirrorColorRef = useRef<MirrorColorId>(mirrorColor);

  useEffect(() => {
    onFinishedRef.current = onControllerFinished;
  }, [onControllerFinished]);

  useEffect(() => {
    onPyraminxFinishedRef.current = onPyraminxControllerFinished;
  }, [onPyraminxControllerFinished]);

  useEffect(() => {
    onGearFinishedRef.current = onGearControllerFinished;
  }, [onGearControllerFinished]);

  useEffect(() => {
    onTwistyFinishedRef.current = onTwistyControllerFinished;
  }, [onTwistyControllerFinished]);

  useEffect(() => {
    cubeModeRef.current = cubeMode;
  }, [cubeMode]);

  useEffect(() => {
    mirrorColorRef.current = mirrorColor;
  }, [mirrorColor]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let disposed = false;
    let width = Math.max(1, container.clientWidth);
    let height = Math.max(1, container.clientHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resizeCanvas = (): boolean => {
      const nextWidth = Math.max(1, container.clientWidth);
      const nextHeight = Math.max(1, container.clientHeight);
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(nextWidth * nextDpr);
      const targetH = Math.round(nextHeight * nextDpr);
      if (
        width !== nextWidth ||
        height !== nextHeight ||
        dpr !== nextDpr ||
        canvas.width !== targetW ||
        canvas.height !== targetH
      ) {
        width = nextWidth;
        height = nextHeight;
        dpr = nextDpr;
        canvas.width = targetW;
        canvas.height = targetH;
        return true;
      }
      return false;
    };
    resizeCanvas();

    const camera = new PerspectiveCamera(42, width / height, 0.1, 50);
    camera.position.set(...DEFAULT_CAMERA_POSITION);
    const target = new Vector3(...DEFAULT_CAMERA_TARGET);
    camera.lookAt(target);
    camera.updateMatrixWorld();

    const spherical = new Spherical();
    const offsetVec = new Vector3();
    offsetVec.copy(camera.position).sub(target);
    spherical.setFromVector3(offsetVec);

    let lastSeenResetSignal = resetSignalRef.current;
    const resetAnim = {
      active: false,
      elapsed: 0,
      duration: 0.45,
      startPos: new Vector3(...DEFAULT_CAMERA_POSITION),
      startTarget: new Vector3(...DEFAULT_CAMERA_TARGET),
      endPos: new Vector3(...DEFAULT_CAMERA_POSITION),
      endTarget: new Vector3(...DEFAULT_CAMERA_TARGET),
    };

    const activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist: number | null = null;

    const onPointerDown = (e: PointerEvent) => {
      resetAnim.active = false;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = activePointers.get(e.pointerId);
      if (!prev) return;

      if (activePointers.size === 1) {
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        offsetVec.copy(camera.position).sub(target);
        spherical.setFromVector3(offsetVec);
        const denom = Math.max(240, height);
        spherical.theta -= ((2 * Math.PI * dx) / denom) * ROTATE_SPEED;
        spherical.phi = Math.max(
          MIN_PHI,
          Math.min(MAX_PHI, spherical.phi - ((2 * Math.PI * dy) / denom) * ROTATE_SPEED)
        );
        offsetVec.setFromSpherical(spherical);
        camera.position.copy(target).add(offsetVec);
        camera.lookAt(target);
        camera.updateMatrixWorld();
      } else if (activePointers.size === 2) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist !== null && dist > 0) {
          const scale = lastPinchDist / dist;
          offsetVec.copy(camera.position).sub(target);
          spherical.setFromVector3(offsetVec);
          spherical.radius = Math.max(
            MIN_DISTANCE,
            Math.min(MAX_DISTANCE, spherical.radius * scale)
          );
          offsetVec.setFromSpherical(spherical);
          camera.position.copy(target).add(offsetVec);
          camera.lookAt(target);
          camera.updateMatrixWorld();
        }
        lastPinchDist = dist;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) {
        lastPinchDist = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      resetAnim.active = false;
      offsetVec.copy(camera.position).sub(target);
      spherical.setFromVector3(offsetVec);
      const factor = Math.pow(1.0012, e.deltaY);
      spherical.radius = Math.max(
        MIN_DISTANCE,
        Math.min(MAX_DISTANCE, spherical.radius * factor)
      );
      offsetVec.setFromSpherical(spherical);
      camera.position.copy(target).add(offsetVec);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // Reusable math scratch objects (zero per-frame heap allocation in loop)
    const invQuat = new Quaternion();
    const vecX = new Vector3();
    const vecY = new Vector3();
    const vecZ = new Vector3();
    const orientationSnapshot: RawCubeOrientationInput = {
      xDeg: 0,
      yDeg: 0,
      zDeg: 0,
      azimuthDeg: 0,
      elevationDeg: 0,
      axisX: { x: 1, y: 0, z: 0 },
      axisY: { x: 0, y: 1, z: 0 },
      axisZ: { x: 0, y: 0, z: 1 },
    };

    const lightA = new Vector3(6, 10, 8).normalize();
    const lightB = new Vector3(-7, -4, -6).normalize();
    const lightC = new Vector3(-6, 6, 4).normalize();

    const cubieQuat = new Quaternion();
    const cubieEuler = new Euler();
    const cubiePos = new Vector3();
    const tmpWorld = new Vector3();
    const tmpNormal = new Vector3();
    const tmpNormalCam = new Vector3();
    const tmpCam = new Vector3();
    const tmpCenterCam = new Vector3();
    const tmpNegCenter = new Vector3();
    const tmpUVec = new Vector3();
    const tmpVVec = new Vector3();
    const tmpCorner = new Vector3();
    const tmpViewDir = new Vector3();
    const tmpHalfVec = new Vector3();
    const ringEuler = new Euler();
    const ringQuat = new Quaternion();
    const ringLocalPt = new Vector3();
    const ringPtA = new Vector3();
    const ringPtB = new Vector3();

    const projectPoint = (
      world: Vector3,
      focal: number,
      cx: number,
      cy: number
    ): { x: number; y: number; z: number } | null => {
      tmpCam.copy(world).applyMatrix4(camera.matrixWorldInverse);
      if (tmpCam.z >= -0.1) return null;
      const invZ = focal / -tmpCam.z;
      return {
        x: cx + tmpCam.x * invZ,
        y: cy - tmpCam.y * invZ,
        z: tmpCam.z,
      };
    };

    const drawRingSet = (
      pass: 'back' | 'front',
      cubeDepthZ: number,
      focal: number,
      cx: number,
      cy: number
    ) => {
      const snap = getCubeOrientation();

      for (const spec of RING_SPECS) {
        ringEuler.set(spec.rotation[0], spec.rotation[1], spec.rotation[2], 'XYZ');
        ringQuat.setFromEuler(ringEuler);

        const deg =
          spec.axis === 'X'
            ? snap.xDeg
            : spec.axis === 'Y'
              ? snap.yDeg
              : snap.zDeg;
        const positive =
          spec.axis === 'X'
            ? snap.xPositive
            : spec.axis === 'Y'
              ? snap.yPositive
              : snap.zPositive;
        const arcColor = positive ? '#22c55e' : '#ef4444';

        // Base ring (64 segments)
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(31, 214, 92, 0.34)';
        const baseSegs = 64;
        for (let i = 0; i < baseSegs; i++) {
          const t0 = (i / baseSegs) * Math.PI * 2;
          const t1 = ((i + 1) / baseSegs) * Math.PI * 2;
          ringPtA
            .set(spec.radius * Math.cos(t0), spec.radius * Math.sin(t0), 0)
            .applyQuaternion(ringQuat);
          ringPtB
            .set(spec.radius * Math.cos(t1), spec.radius * Math.sin(t1), 0)
            .applyQuaternion(ringQuat);
          const sA = projectPoint(ringPtA, focal, cx, cy);
          const sB = projectPoint(ringPtB, focal, cx, cy);
          if (!sA || !sB) continue;
          const midZ = (sA.z + sB.z) * 0.5;
          if ((pass === 'back' && midZ < cubeDepthZ) || (pass === 'front' && midZ >= cubeDepthZ)) {
            ctx.beginPath();
            ctx.moveTo(sA.x, sA.y);
            ctx.lineTo(sB.x, sB.y);
            ctx.stroke();
          }
        }

        // 24 radial ticks
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(31, 214, 92, 0.45)';
        for (let i = 0; i < 24; i++) {
          const rad = (i / 24) * Math.PI * 2;
          const isMajor = i % 6 === 0;
          const isMedium = i % 3 === 0;
          const rIn = spec.radius + 0.018;
          const rOut = spec.radius + (isMajor ? 0.088 : isMedium ? 0.068 : 0.052);
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          ringPtA.set(rIn * cos, rIn * sin, 0).applyQuaternion(ringQuat);
          ringPtB.set(rOut * cos, rOut * sin, 0).applyQuaternion(ringQuat);
          const sA = projectPoint(ringPtA, focal, cx, cy);
          const sB = projectPoint(ringPtB, focal, cx, cy);
          if (!sA || !sB) continue;
          const midZ = (sA.z + sB.z) * 0.5;
          if ((pass === 'back' && midZ < cubeDepthZ) || (pass === 'front' && midZ >= cubeDepthZ)) {
            ctx.beginPath();
            ctx.moveTo(sA.x, sA.y);
            ctx.lineTo(sB.x, sB.y);
            ctx.stroke();
          }
        }

        // Dynamic angle arc
        const arcRadius = spec.radius - 0.032;
        if (Math.abs(deg) >= 0.5) {
          const arcSegs = 40;
          const totalRad = deg * DEG2RAD;
          ctx.lineWidth = 3.0;
          ctx.strokeStyle = arcColor;
          for (let i = 0; i < arcSegs; i++) {
            const t0 = (i / arcSegs) * totalRad;
            const t1 = ((i + 1) / arcSegs) * totalRad;
            ringPtA
              .set(arcRadius * Math.cos(t0), arcRadius * Math.sin(t0), 0)
              .applyQuaternion(ringQuat);
            ringPtB
              .set(arcRadius * Math.cos(t1), arcRadius * Math.sin(t1), 0)
              .applyQuaternion(ringQuat);
            const sA = projectPoint(ringPtA, focal, cx, cy);
            const sB = projectPoint(ringPtB, focal, cx, cy);
            if (!sA || !sB) continue;
            const midZ = (sA.z + sB.z) * 0.5;
            if ((pass === 'back' && midZ < cubeDepthZ) || (pass === 'front' && midZ >= cubeDepthZ)) {
              ctx.beginPath();
              ctx.moveTo(sA.x, sA.y);
              ctx.lineTo(sB.x, sB.y);
              ctx.stroke();
            }
          }
        }

        // Origin pip & tip pip
        ringLocalPt.set(arcRadius, 0, 0).applyQuaternion(ringQuat);
        const originScreen = projectPoint(ringLocalPt, focal, cx, cy);
        if (
          originScreen &&
          ((pass === 'back' && originScreen.z < cubeDepthZ) ||
            (pass === 'front' && originScreen.z >= cubeDepthZ))
        ) {
          ctx.fillStyle = '#b6ffcc';
          ctx.beginPath();
          ctx.arc(originScreen.x, originScreen.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

        const tipRad = deg * DEG2RAD;
        ringLocalPt
          .set(arcRadius * Math.cos(tipRad), arcRadius * Math.sin(tipRad), 0)
          .applyQuaternion(ringQuat);
        const tipScreen = projectPoint(ringLocalPt, focal, cx, cy);
        if (
          tipScreen &&
          ((pass === 'back' && tipScreen.z < cubeDepthZ) ||
            (pass === 'front' && tipScreen.z >= cubeDepthZ))
        ) {
          ctx.fillStyle = arcColor;
          ctx.beginPath();
          ctx.arc(tipScreen.x, tipScreen.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        // Stem + Axis badge
        ringPtA.set(spec.stemStart[0], spec.stemStart[1], spec.stemStart[2]);
        ringPtB.set(spec.stemEnd[0], spec.stemEnd[1], spec.stemEnd[2]);
        const sStart = projectPoint(ringPtA, focal, cx, cy);
        const sEnd = projectPoint(ringPtB, focal, cx, cy);
        if (sStart && sEnd) {
          const midZ = (sStart.z + sEnd.z) * 0.5;
          if ((pass === 'back' && midZ < cubeDepthZ) || (pass === 'front' && midZ >= cubeDepthZ)) {
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = 'rgba(182, 255, 204, 0.55)';
            ctx.beginPath();
            ctx.moveTo(sStart.x, sStart.y);
            ctx.lineTo(sEnd.x, sEnd.y);
            ctx.stroke();
          }
        }

        ringLocalPt.set(spec.labelPos[0], spec.labelPos[1], spec.labelPos[2]);
        const labelScreen = projectPoint(ringLocalPt, focal, cx, cy);
        if (
          labelScreen &&
          ((pass === 'back' && labelScreen.z < cubeDepthZ) ||
            (pass === 'front' && labelScreen.z >= cubeDepthZ))
        ) {
          const box = 18;
          ctx.fillStyle = 'rgba(2, 12, 7, 0.92)';
          ctx.strokeStyle = 'rgba(51, 255, 119, 0.85)';
          ctx.lineWidth = 1.3;
          ctx.fillRect(labelScreen.x - box / 2, labelScreen.y - box / 2, box, box);
          ctx.strokeRect(labelScreen.x - box / 2, labelScreen.y - box / 2, box, box);
          ctx.fillStyle = '#b6ffcc';
          ctx.font = 'bold 11px "Share Tech Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(spec.axis, labelScreen.x, labelScreen.y + 0.5);
        }
      }
    };

    const drawPoly = (
      pts: Array<{ x: number; y: number }>,
      fill: string,
      stroke?: string
    ) => {
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    };

    const drawQuad = (
      pts: Array<{ x: number; y: number }>,
      fill: string,
      stroke?: string
    ) => {
      drawPoly(pts, fill, stroke);
    };

    let rafId = 0;
    let lastTime = performance.now();

    const renderScene = () => {
      // Render 3D scene onto 2D canvas
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const focal = (height / 2) / Math.tan((42 * DEG2RAD) / 2);
      const cx = width / 2;
      const cy = height / 2;

      tmpCenterCam.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse);
      const cubeDepthZ = tmpCenterCam.z;

      drawRingSet('back', cubeDepthZ, focal, cx, cy);

      const bodyPalette = getInnerBodyPalette(DEFAULT_INNER_BODY_COLOR);

      if (cubeModeRef.current === 'master-pyraminx' && pyraminxPiecesRef) {
        const sortedPieces = pyraminxPiecesRef.current.map((piece) => {
          const spec = getPyraminxPieceSpec(piece.id);
          const pose = pyraminxPoses.get(piece.id);
          if (pose) {
            cubiePos.set(pose.position[0], pose.position[1], pose.position[2]);
            cubieQuat.set(
              pose.quaternion[0],
              pose.quaternion[1],
              pose.quaternion[2],
              pose.quaternion[3]
            );
          } else {
            cubieQuat.set(
              piece.quat[0],
              piece.quat[1],
              piece.quat[2],
              piece.quat[3]
            );
            cubiePos
              .set(spec.homeCenter[0], spec.homeCenter[1], spec.homeCenter[2])
              .applyQuaternion(cubieQuat);
          }
          tmpCam.copy(cubiePos).applyMatrix4(camera.matrixWorldInverse);
          return {
            piece,
            spec,
            pos: [cubiePos.x, cubiePos.y, cubiePos.z] as [number, number, number],
            quat: [cubieQuat.x, cubieQuat.y, cubieQuat.z, cubieQuat.w] as [
              number,
              number,
              number,
              number,
            ],
            distSq: tmpCam.lengthSq(),
          };
        });
        sortedPieces.sort((a, b) =>
          Math.abs(b.distSq - a.distSq) > 1e-6
            ? b.distSq - a.distSq
            : a.piece.id.localeCompare(b.piece.id)
        );

        for (const item of sortedPieces) {
          cubiePos.set(item.pos[0], item.pos[1], item.pos[2]);
          cubieQuat.set(item.quat[0], item.quat[1], item.quat[2], item.quat[3]);

          // Dark tetrahedral/octahedral body faces
          for (const [ia, ib, ic] of item.spec.bodyFaces) {
            const va = item.spec.localVertices[ia];
            const vb = item.spec.localVertices[ib];
            const vc = item.spec.localVertices[ic];
            tmpUVec.set(vb[0] - va[0], vb[1] - va[1], vb[2] - va[2]);
            tmpVVec.set(vc[0] - va[0], vc[1] - va[1], vc[2] - va[2]);
            tmpNormal.crossVectors(tmpUVec, tmpVVec).normalize().applyQuaternion(cubieQuat);

            tmpWorld
              .set(
                (va[0] + vb[0] + vc[0]) / 3,
                (va[1] + vb[1] + vc[1]) / 3,
                (va[2] + vb[2] + vc[2]) / 3
              )
              .applyQuaternion(cubieQuat)
              .add(cubiePos);
            tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
            tmpNegCenter.copy(tmpCenterCam).negate();
            tmpNormalCam.copy(tmpNormal).transformDirection(camera.matrixWorldInverse);
            if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

            const p0 = projectPoint(
              tmpCorner.set(va[0], va[1], va[2]).applyQuaternion(cubieQuat).add(cubiePos),
              focal,
              cx,
              cy
            );
            const p1 = projectPoint(
              tmpCorner.set(vb[0], vb[1], vb[2]).applyQuaternion(cubieQuat).add(cubiePos),
              focal,
              cx,
              cy
            );
            const p2 = projectPoint(
              tmpCorner.set(vc[0], vc[1], vc[2]).applyQuaternion(cubieQuat).add(cubiePos),
              focal,
              cx,
              cy
            );
            if (!p0 || !p1 || !p2) continue;

            const shade =
              0.55 +
              0.35 * Math.max(0, tmpNormal.dot(lightA)) +
              0.18 * Math.max(0, tmpNormal.dot(lightB)) +
              0.12 * Math.max(0, tmpNormal.dot(lightC));
            drawPoly(
              [p0, p1, p2],
              getShadedHex(bodyPalette.pyraminxBody, shade),
              bodyPalette.pyraminxEdgeStroke
            );
          }

          // Outer colored triangular stickers
          for (const sticker of item.spec.outerStickers) {
            tmpNormal
              .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
              .applyQuaternion(cubieQuat);
            tmpWorld
              .set(sticker.position[0], sticker.position[1], sticker.position[2])
              .applyQuaternion(cubieQuat)
              .add(cubiePos);
            tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
            tmpNegCenter.copy(tmpCenterCam).negate();
            tmpNormalCam.copy(tmpNormal).transformDirection(camera.matrixWorldInverse);
            if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

            const [c0, c1, c2] = sticker.localCorners;
            const p0 = projectPoint(
              tmpCorner.set(c0[0], c0[1], c0[2]).applyQuaternion(cubieQuat).add(cubiePos),
              focal,
              cx,
              cy
            );
            const p1 = projectPoint(
              tmpCorner.set(c1[0], c1[1], c1[2]).applyQuaternion(cubieQuat).add(cubiePos),
              focal,
              cx,
              cy
            );
            const p2 = projectPoint(
              tmpCorner.set(c2[0], c2[1], c2[2]).applyQuaternion(cubieQuat).add(cubiePos),
              focal,
              cx,
              cy
            );
            if (!p0 || !p1 || !p2) continue;

            const shade =
              0.78 +
              0.22 * Math.max(0, tmpNormal.dot(lightA)) +
              0.1 * Math.max(0, tmpNormal.dot(lightB)) +
              0.06 * Math.max(0, tmpNormal.dot(lightC));
            drawPoly([p0, p1, p2], getShadedHex(sticker.color, shade), 'rgba(0,0,0,0.45)');
          }
        }

        drawRingSet('front', cubeDepthZ, focal, cx, cy);
        return;
      }

      if (cubeModeRef.current === 'gear-cube' && gearPiecesRef) {
        const sortedGear = gearPiecesRef.current.map((piece) => {
          const spec = getGearPieceSpec(piece.id);
          const pose = gearPoses.get(piece.id);
          if (pose) {
            cubiePos.set(pose.position[0], pose.position[1], pose.position[2]);
            cubieQuat.set(
              pose.quaternion[0],
              pose.quaternion[1],
              pose.quaternion[2],
              pose.quaternion[3]
            );
          } else {
            cubiePos.set(
              piece.position[0] * GEAR_SPACING,
              piece.position[1] * GEAR_SPACING,
              piece.position[2] * GEAR_SPACING
            );
            cubieQuat.set(
              piece.quat[0],
              piece.quat[1],
              piece.quat[2],
              piece.quat[3]
            );
          }
          tmpCam.copy(cubiePos).applyMatrix4(camera.matrixWorldInverse);
          return {
            piece,
            spec,
            pos: [cubiePos.x, cubiePos.y, cubiePos.z] as [number, number, number],
            quat: [cubieQuat.x, cubieQuat.y, cubieQuat.z, cubieQuat.w] as [
              number,
              number,
              number,
              number,
            ],
            distSq: tmpCam.lengthSq(),
          };
        });
        sortedGear.sort((a, b) =>
          Math.abs(b.distSq - a.distSq) > 1e-6
            ? b.distSq - a.distSq
            : a.piece.id.localeCompare(b.piece.id)
        );

        const projectGearContour = (
          worldCenter: Vector3,
          uVec: Vector3,
          vVec: Vector3,
          pts: readonly Point2D[],
          offsetX = 0,
          offsetY = 0
        ): Array<{ x: number; y: number }> => {
          const out: Array<{ x: number; y: number }> = [];
          for (const [px, py] of pts) {
            const pt = projectPoint(
              tmpCorner
                .copy(worldCenter)
                .addScaledVector(uVec, px + offsetX)
                .addScaledVector(vVec, py + offsetY),
              focal,
              cx,
              cy
            );
            if (pt) out.push(pt);
          }
          return out;
        };

        // Pass 1: Recessed internal mechanical sub-assemblies (cores, spur rings, carrier tracks, corner pinions)
        for (const item of sortedGear) {
          cubiePos.set(item.pos[0], item.pos[1], item.pos[2]);
          cubieQuat.set(item.quat[0], item.quat[1], item.quat[2], item.quat[3]);

          const halfCore =
            item.spec.kind === 'corner'
              ? 0.345
              : item.spec.kind === 'edge'
                ? 0.335
                : 0.32;
          const isEdge = item.spec.kind === 'edge';

          for (const face of BOX_FACES) {
            tmpNormal
              .set(face.normal[0], face.normal[1], face.normal[2])
              .applyQuaternion(cubieQuat);
            tmpWorld
              .copy(tmpNormal)
              .multiplyScalar(halfCore)
              .add(cubiePos);
            tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
            tmpNegCenter.copy(tmpCenterCam).negate();
            tmpNormalCam
              .copy(tmpNormal)
              .transformDirection(camera.matrixWorldInverse);
            if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

            tmpUVec
              .set(face.u[0], face.u[1], face.u[2])
              .applyQuaternion(cubieQuat)
              .multiplyScalar(halfCore);
            tmpVVec
              .set(face.v[0], face.v[1], face.v[2])
              .applyQuaternion(cubieQuat)
              .multiplyScalar(halfCore);

            const c0 = projectPoint(
              tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec),
              focal,
              cx,
              cy
            );
            const c1 = projectPoint(
              tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec),
              focal,
              cx,
              cy
            );
            const c2 = projectPoint(
              tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec),
              focal,
              cx,
              cy
            );
            const c3 = projectPoint(
              tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec),
              focal,
              cx,
              cy
            );
            if (!c0 || !c1 || !c2 || !c3) continue;

            const coreShade =
              0.55 +
              0.38 * Math.max(0, tmpNormal.dot(lightA)) +
              0.2 * Math.max(0, tmpNormal.dot(lightB));
            drawQuad(
              [c0, c1, c2, c3],
              getShadedHex(
                isEdge ? bodyPalette.gearEdgeCoreFill : bodyPalette.gearCoreFill,
                coreShade
              ),
              isEdge ? bodyPalette.gearEdgeCoreStroke : bodyPalette.gearOutline
            );
          }

          if (item.spec.kind === 'center' || item.spec.kind === 'corner') {
            for (const sticker of item.spec.stickers) {
              tmpNormal
                .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
                .applyQuaternion(cubieQuat);
              tmpWorld
                .copy(tmpNormal)
                .multiplyScalar(0.36)
                .add(cubiePos);
              tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
              tmpNegCenter.copy(tmpCenterCam).negate();
              tmpNormalCam
                .copy(tmpNormal)
                .transformDirection(camera.matrixWorldInverse);
              if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

              const basis = getGearStickerBasis(
                item.spec.kind,
                item.spec.homePosition,
                sticker.normal
              );
              tmpUVec.copy(basis.right).applyQuaternion(cubieQuat);
              tmpVVec.copy(basis.up).applyQuaternion(cubieQuat);

              const mechShade =
                0.68 +
                0.45 * Math.max(0, tmpNormal.dot(lightA)) +
                0.24 * Math.max(0, tmpNormal.dot(lightB)) +
                0.14 * Math.max(0, tmpNormal.dot(lightC));

              if (item.spec.kind === 'center') {
                // 16-tooth gunmetal inner spur-gear ring behind surrounding pieces
                tmpWorld.copy(tmpNormal).multiplyScalar(0.345).add(cubiePos);
                const spurPts = projectGearContour(
                  tmpWorld,
                  tmpUVec,
                  tmpVVec,
                  INNER_SPUR_RING_POINTS
                );
                if (spurPts.length >= 3) {
                  drawPoly(
                    spurPts,
                    getShadedHex(bodyPalette.gearGunmetal, mechShade),
                    bodyPalette.gearOutline
                  );
                }

                // Stepped carrier track ring
                tmpWorld.copy(tmpNormal).multiplyScalar(0.365).add(cubiePos);
                const trackPts = projectGearContour(
                  tmpWorld,
                  tmpUVec,
                  tmpVVec,
                  CENTER_CARRIER_RING_POINTS
                );
                if (trackPts.length >= 3) {
                  drawPoly(
                    trackPts,
                    getShadedHex(bodyPalette.gearCharcoal, mechShade),
                    bodyPalette.gearCharcoalStroke
                  );
                }

                // 4 H-bridge yokes + gunmetal/silver center pin bosses
                tmpWorld.copy(tmpNormal).multiplyScalar(0.382).add(cubiePos);
                const bridgeFill = getShadedHex(bodyPalette.gearCharcoal, mechShade);
                const pinFill = getShadedHex(bodyPalette.gearGunmetalPin, mechShade);
                for (const [lx, ly] of CENTER_BRIDGE_OFFSETS) {
                  const ang = Math.atan2(ly, lx);
                  const cosA = Math.cos(ang);
                  const sinA = Math.sin(ang);
                  const halfR = 0.055;
                  const halfT = 0.12;
                  const rectCorners: Array<[number, number]> = [
                    [-halfR, -halfT],
                    [halfR, -halfT],
                    [halfR, halfT],
                    [-halfR, halfT],
                  ];
                  const lugPts: Array<{ x: number; y: number }> = [];
                  for (const [rx, ry] of rectCorners) {
                    const pt = projectPoint(
                      tmpCorner
                        .copy(tmpWorld)
                        .addScaledVector(tmpUVec, lx + rx * cosA - ry * sinA)
                        .addScaledVector(tmpVVec, ly + rx * sinA + ry * cosA),
                      focal,
                      cx,
                      cy
                    );
                    if (pt) lugPts.push(pt);
                  }
                  if (lugPts.length >= 3) {
                    drawPoly(lugPts, bridgeFill, bodyPalette.gearOutline);
                  }

                  const pinDia = 0.04;
                  const pinPts: Array<{ x: number; y: number }> = [];
                  for (const [px, py] of [
                    [pinDia, 0],
                    [0, pinDia],
                    [-pinDia, 0],
                    [0, -pinDia],
                  ] as const) {
                    const pt = projectPoint(
                      tmpCorner
                        .copy(tmpWorld)
                        .addScaledVector(tmpUVec, lx + px)
                        .addScaledVector(tmpVVec, ly + py),
                      focal,
                      cx,
                      cy
                    );
                    if (pt) pinPts.push(pt);
                  }
                  if (pinPts.length >= 3) {
                    drawPoly(pinPts, pinFill, bodyPalette.gearOutline);
                  }
                }
              } else {
                // Corner diagonal pinion boss + stepped inner pin inside pocket
                tmpWorld.copy(tmpNormal).multiplyScalar(0.36).add(cubiePos);
                const hubPts = projectGearContour(
                  tmpWorld,
                  tmpUVec,
                  tmpVVec,
                  CORNER_PINION_HUB_POINTS,
                  0.21,
                  0.21
                );
                if (hubPts.length >= 3) {
                  drawPoly(
                    hubPts,
                    getShadedHex(bodyPalette.gearPinionFill, mechShade),
                    bodyPalette.gearOutline
                  );
                }
                const pinPts: Array<{ x: number; y: number }> = [];
                for (const [px, py] of [
                  [0.045, 0],
                  [0, 0.045],
                  [-0.045, 0],
                  [0, -0.045],
                ] as const) {
                  const pt = projectPoint(
                    tmpCorner
                      .copy(tmpWorld)
                      .addScaledVector(tmpUVec, 0.21 + px)
                      .addScaledVector(tmpVVec, 0.21 + py),
                    focal,
                    cx,
                    cy
                  );
                  if (pt) pinPts.push(pt);
                }
                if (pinPts.length >= 3) {
                  drawPoly(
                    pinPts,
                    getShadedHex(bodyPalette.gearCharcoal, mechShade),
                    bodyPalette.gearOutline
                  );
                }
              }
            }
          }
        }

        // Pass 2: Outer molded glossy-satin black housings and vivid colored gear panels
        for (const item of sortedGear) {
          cubiePos.set(item.pos[0], item.pos[1], item.pos[2]);
          cubieQuat.set(item.quat[0], item.quat[1], item.quat[2], item.quat[3]);

          const contours = getGearContoursForKind(item.spec.kind);
          const bodyDist = 0.422;
          const tileDist = 0.448;

          for (const sticker of item.spec.stickers) {
            tmpNormal
              .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
              .applyQuaternion(cubieQuat);
            tmpWorld
              .copy(tmpNormal)
              .multiplyScalar(tileDist)
              .add(cubiePos);
            tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
            tmpNegCenter.copy(tmpCenterCam).negate();
            tmpNormalCam
              .copy(tmpNormal)
              .transformDirection(camera.matrixWorldInverse);
            if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

            const basis = getGearStickerBasis(
              item.spec.kind,
              item.spec.homePosition,
              sticker.normal
            );
            tmpUVec.copy(basis.right).applyQuaternion(cubieQuat);
            tmpVVec.copy(basis.up).applyQuaternion(cubieQuat);

            const bodyShade =
              0.74 +
              0.36 * Math.max(0, tmpNormal.dot(lightA)) +
              0.2 * Math.max(0, tmpNormal.dot(lightB)) +
              0.12 * Math.max(0, tmpNormal.dot(lightC));
            const tileShade =
              0.8 +
              0.2 * Math.max(0, tmpNormal.dot(lightA)) +
              0.09 * Math.max(0, tmpNormal.dot(lightB)) +
              0.05 * Math.max(0, tmpNormal.dot(lightC));

            // Molded inner body housing rim
            tmpWorld.copy(tmpNormal).multiplyScalar(bodyDist).add(cubiePos);
            const bodyPts = projectGearContour(
              tmpWorld,
              tmpUVec,
              tmpVVec,
              contours.body
            );
            if (bodyPts.length >= 3) {
              drawPoly(
                bodyPts,
                getShadedHex(bodyPalette.gearHousing, bodyShade),
                bodyPalette.gearHousingRimStroke
              );
            }

            // Sculpted vivid colored gear panel on top
            tmpWorld.copy(tmpNormal).multiplyScalar(tileDist).add(cubiePos);
            const tilePts = projectGearContour(
              tmpWorld,
              tmpUVec,
              tmpVVec,
              contours.tile
            );
            if (tilePts.length >= 3) {
              drawPoly(
                tilePts,
                getShadedHex(sticker.color, tileShade),
                'rgba(8, 10, 14, 0.72)'
              );
            }
          }
        }

        drawRingSet('front', cubeDepthZ, focal, cx, cy);
        return;
      }

      if (isGenericPuzzleMode(cubeModeRef.current) && twistyPiecesRef) {
        const def = getTwistyPuzzleDefinition(cubeModeRef.current);
        const sortedTwisty = twistyPiecesRef.current
          .map((piece) => {
            const spec = def.pieceMap.get(piece.id);
            if (!spec) return null;
            const pose = twistyPoses.get(piece.id);
            if (pose) {
              cubiePos.set(pose.position[0], pose.position[1], pose.position[2]);
              cubieQuat.set(
                pose.quaternion[0],
                pose.quaternion[1],
                pose.quaternion[2],
                pose.quaternion[3]
              );
            } else {
              cubiePos.set(piece.position[0], piece.position[1], piece.position[2]);
              cubieQuat.set(
                piece.quat[0],
                piece.quat[1],
                piece.quat[2],
                piece.quat[3]
              );
            }
            tmpCam.copy(cubiePos).applyMatrix4(camera.matrixWorldInverse);
            return {
              piece,
              spec,
              pos: [cubiePos.x, cubiePos.y, cubiePos.z] as [number, number, number],
              quat: [cubieQuat.x, cubieQuat.y, cubieQuat.z, cubieQuat.w] as [
                number,
                number,
                number,
                number,
              ],
              distSq: tmpCam.lengthSq(),
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        sortedTwisty.sort((a, b) =>
          Math.abs(b.distSq - a.distSq) > 1e-6
            ? b.distSq - a.distSq
            : a.piece.id.localeCompare(b.piece.id)
        );

        for (const item of sortedTwisty) {
          cubiePos.set(item.pos[0], item.pos[1], item.pos[2]);
          cubieQuat.set(item.quat[0], item.quat[1], item.quat[2], item.quat[3]);

          if (item.spec.body.kind === 'rounded-box') {
            const hx = item.spec.body.size[0] / 2;
            const hy = item.spec.body.size[1] / 2;
            const hz = item.spec.body.size[2] / 2;

            for (const face of BOX_FACES) {
              const fn = face.normal;
              const nExt = Math.abs(fn[0]) * hx + Math.abs(fn[1]) * hy + Math.abs(fn[2]) * hz;
              const uExt = Math.abs(face.u[0]) * hx + Math.abs(face.u[1]) * hy + Math.abs(face.u[2]) * hz;
              const vExt = Math.abs(face.v[0]) * hx + Math.abs(face.v[1]) * hy + Math.abs(face.v[2]) * hz;

              tmpNormal.set(fn[0], fn[1], fn[2]).applyQuaternion(cubieQuat);
              tmpWorld.copy(tmpNormal).multiplyScalar(nExt).add(cubiePos);
              tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
              tmpNegCenter.copy(tmpCenterCam).negate();
              tmpNormalCam.copy(tmpNormal).transformDirection(camera.matrixWorldInverse);
              if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

              tmpUVec.set(face.u[0], face.u[1], face.u[2]).applyQuaternion(cubieQuat).multiplyScalar(uExt);
              tmpVVec.set(face.v[0], face.v[1], face.v[2]).applyQuaternion(cubieQuat).multiplyScalar(vExt);

              const c0 = projectPoint(tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec), focal, cx, cy);
              const c1 = projectPoint(tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec), focal, cx, cy);
              const c2 = projectPoint(tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec), focal, cx, cy);
              const c3 = projectPoint(tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec), focal, cx, cy);
              if (!c0 || !c1 || !c2 || !c3) continue;

              const shade =
                0.55 +
                0.35 * Math.max(0, tmpNormal.dot(lightA)) +
                0.18 * Math.max(0, tmpNormal.dot(lightB)) +
                0.12 * Math.max(0, tmpNormal.dot(lightC));
              drawQuad(
                [c0, c1, c2, c3],
                getShadedHex(bodyPalette.rubikPlastic, shade),
                bodyPalette.rubikEdgeStroke
              );
            }

            for (const sticker of item.spec.body.stickers) {
              tmpNormal.set(sticker.normal[0], sticker.normal[1], sticker.normal[2]).applyQuaternion(cubieQuat);
              tmpWorld.copy(tmpNormal).multiplyScalar(sticker.offset + 0.008).add(cubiePos);
              tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
              tmpNegCenter.copy(tmpCenterCam).negate();
              tmpNormalCam.copy(tmpNormal).transformDirection(camera.matrixWorldInverse);
              if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

              tmpUVec.set(sticker.u[0], sticker.u[1], sticker.u[2]).applyQuaternion(cubieQuat).multiplyScalar(sticker.width / 2);
              tmpVVec.set(sticker.v[0], sticker.v[1], sticker.v[2]).applyQuaternion(cubieQuat).multiplyScalar(sticker.height / 2);

              const s0 = projectPoint(tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec), focal, cx, cy);
              const s1 = projectPoint(tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec), focal, cx, cy);
              const s2 = projectPoint(tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec), focal, cx, cy);
              const s3 = projectPoint(tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec), focal, cx, cy);
              if (!s0 || !s1 || !s2 || !s3) continue;

              const shade =
                0.78 +
                0.22 * Math.max(0, tmpNormal.dot(lightA)) +
                0.1 * Math.max(0, tmpNormal.dot(lightB)) +
                0.06 * Math.max(0, tmpNormal.dot(lightC));
              drawQuad([s0, s1, s2, s3], getShadedHex(sticker.color, shade), 'rgba(0,0,0,0.45)');
            }
          } else {
            const polyAssets = getSwPolyFaces(item.spec);

            for (const face of polyAssets.bodyFaces) {
              const verts = face.vertices;
              if (verts.length < 3) continue;
              tmpNormal.set(face.normal[0], face.normal[1], face.normal[2]).applyQuaternion(cubieQuat);

              let mx = 0;
              let my = 0;
              let mz = 0;
              for (const v of verts) {
                mx += v[0];
                my += v[1];
                mz += v[2];
              }
              tmpWorld
                .set(mx / verts.length, my / verts.length, mz / verts.length)
                .applyQuaternion(cubieQuat)
                .add(cubiePos);
              tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
              tmpNegCenter.copy(tmpCenterCam).negate();
              tmpNormalCam.copy(tmpNormal).transformDirection(camera.matrixWorldInverse);
              if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

              const pts: Array<{ x: number; y: number }> = [];
              for (const v of verts) {
                const pt = projectPoint(
                  tmpCorner.set(v[0], v[1], v[2]).applyQuaternion(cubieQuat).add(cubiePos),
                  focal,
                  cx,
                  cy
                );
                if (pt) pts.push(pt);
              }
              if (pts.length < 3) continue;

              const shade =
                0.55 +
                0.35 * Math.max(0, tmpNormal.dot(lightA)) +
                0.18 * Math.max(0, tmpNormal.dot(lightB)) +
                0.12 * Math.max(0, tmpNormal.dot(lightC));
              drawPoly(
                pts,
                getShadedHex(bodyPalette.rubikPlastic, shade),
                polyAssets.isPillowed ? undefined : bodyPalette.rubikEdgeStroke
              );
            }

            for (const sf of polyAssets.stickerFaces) {
              const verts = sf.vertices;
              if (verts.length < 3) continue;
              tmpNormal.set(sf.normal[0], sf.normal[1], sf.normal[2]).applyQuaternion(cubieQuat);

              let mx = 0;
              let my = 0;
              let mz = 0;
              for (const v of verts) {
                mx += v[0];
                my += v[1];
                mz += v[2];
              }
              tmpWorld
                .set(mx / verts.length, my / verts.length, mz / verts.length)
                .applyQuaternion(cubieQuat)
                .add(cubiePos);
              tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
              tmpNegCenter.copy(tmpCenterCam).negate();
              tmpNormalCam.copy(tmpNormal).transformDirection(camera.matrixWorldInverse);
              if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

              const pts: Array<{ x: number; y: number }> = [];
              for (const v of verts) {
                const pt = projectPoint(
                  tmpCorner.set(v[0], v[1], v[2]).applyQuaternion(cubieQuat).add(cubiePos),
                  focal,
                  cx,
                  cy
                );
                if (pt) pts.push(pt);
              }
              if (pts.length < 3) continue;

              const shade =
                0.78 +
                0.22 * Math.max(0, tmpNormal.dot(lightA)) +
                0.1 * Math.max(0, tmpNormal.dot(lightB)) +
                0.06 * Math.max(0, tmpNormal.dot(lightC));
              drawPoly(
                pts,
                getShadedHex(sf.color, shade),
                polyAssets.isPillowed ? getShadedHex(sf.color, shade) : 'rgba(0,0,0,0.45)'
              );
            }
          }
        }

        drawRingSet('front', cubeDepthZ, focal, cx, cy);
        return;
      }

      const isMirrorMode = cubeModeRef.current === 'mirror-gold';

      // Sort cubies back-to-front by distance from camera
      const sortedCubies = cubiesRef.current.map((cubie) => {
        const t = cubieTransforms.get(cubie.id);
        const rot = t ? t.rotation : ([0, 0, 0] as [number, number, number]);
        if (isMirrorMode) {
          computeMirrorCubieWorldPose(
            cubie.id,
            cubie.stickers,
            rot,
            cubiePos,
            cubieQuat
          );
          tmpCam.copy(cubiePos).applyMatrix4(camera.matrixWorldInverse);
          return {
            cubie,
            pos: [cubiePos.x, cubiePos.y, cubiePos.z] as [number, number, number],
            rot,
            quat: [cubieQuat.x, cubieQuat.y, cubieQuat.z, cubieQuat.w] as [
              number,
              number,
              number,
              number,
            ],
            distSq: tmpCam.lengthSq(),
          };
        }

        const pos = t ? t.position : cubie.position;
        cubiePos.set(pos[0], pos[1], pos[2]);
        tmpCam.copy(cubiePos).applyMatrix4(camera.matrixWorldInverse);
        return {
          cubie,
          pos,
          rot,
          quat: null as [number, number, number, number] | null,
          distSq: tmpCam.lengthSq(),
        };
      });
      sortedCubies.sort((a, b) =>
        Math.abs(b.distSq - a.distSq) > 1e-6
          ? b.distSq - a.distSq
          : a.cubie.id.localeCompare(b.cubie.id)
      );

      if (isMirrorMode) {
        const mirrorHex = getMirrorColorOption(mirrorColorRef.current).hex;
        for (const item of sortedCubies) {
          const spec = getMirrorCubieSpec(item.cubie.id);
          const hx = spec.bodySize[0] / 2;
          const hy = spec.bodySize[1] / 2;
          const hz = spec.bodySize[2] / 2;

          cubiePos.set(item.pos[0], item.pos[1], item.pos[2]);
          if (item.quat) {
            cubieQuat.set(item.quat[0], item.quat[1], item.quat[2], item.quat[3]);
          } else {
            cubieQuat.identity();
          }

          for (const face of BOX_FACES) {
            const faceDist =
              Math.abs(face.normal[0]) * hx +
              Math.abs(face.normal[1]) * hy +
              Math.abs(face.normal[2]) * hz;
            const halfU =
              Math.abs(face.u[0]) * hx +
              Math.abs(face.u[1]) * hy +
              Math.abs(face.u[2]) * hz;
            const halfV =
              Math.abs(face.v[0]) * hx +
              Math.abs(face.v[1]) * hy +
              Math.abs(face.v[2]) * hz;

            tmpNormal
              .set(face.normal[0], face.normal[1], face.normal[2])
              .applyQuaternion(cubieQuat);
            tmpWorld
              .copy(tmpNormal)
              .multiplyScalar(faceDist)
              .add(cubiePos);
            tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
            tmpNegCenter.copy(tmpCenterCam).negate();
            tmpNormalCam
              .copy(tmpNormal)
              .transformDirection(camera.matrixWorldInverse);
            if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

            tmpUVec
              .set(face.u[0], face.u[1], face.u[2])
              .applyQuaternion(cubieQuat)
              .multiplyScalar(halfU);
            tmpVVec
              .set(face.v[0], face.v[1], face.v[2])
              .applyQuaternion(cubieQuat)
              .multiplyScalar(halfV);

            const c0 = projectPoint(
              tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec),
              focal,
              cx,
              cy
            );
            const c1 = projectPoint(
              tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec),
              focal,
              cx,
              cy
            );
            const c2 = projectPoint(
              tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec),
              focal,
              cx,
              cy
            );
            const c3 = projectPoint(
              tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec),
              focal,
              cx,
              cy
            );
            if (!c0 || !c1 || !c2 || !c3) continue;

            const shade =
              0.52 +
              0.35 * Math.max(0, tmpNormal.dot(lightA)) +
              0.18 * Math.max(0, tmpNormal.dot(lightB)) +
              0.12 * Math.max(0, tmpNormal.dot(lightC));
            drawQuad(
              [c0, c1, c2, c3],
              getShadedHex(bodyPalette.mirrorBody, shade),
              bodyPalette.mirrorEdgeStroke
            );
          }

          for (const outerFace of spec.outerFaces) {
            const tileDist =
              Math.abs(outerFace.normal[0]) * hx +
              Math.abs(outerFace.normal[1]) * hy +
              Math.abs(outerFace.normal[2]) * hz +
              MIRROR_TILE_OFFSET_EXTRA +
              MIRROR_TILE_THICKNESS / 2;

            tmpNormal
              .set(outerFace.normal[0], outerFace.normal[1], outerFace.normal[2])
              .applyQuaternion(cubieQuat);
            tmpWorld
              .copy(tmpNormal)
              .multiplyScalar(tileDist)
              .add(cubiePos);
            tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
            tmpNegCenter.copy(tmpCenterCam).negate();
            tmpNormalCam
              .copy(tmpNormal)
              .transformDirection(camera.matrixWorldInverse);
            if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

            const basis = getBasisForNormal(outerFace.normal);
            const halfU = outerFace.tileSize[0] / 2;
            const halfV = outerFace.tileSize[1] / 2;
            tmpUVec
              .set(basis.u[0], basis.u[1], basis.u[2])
              .applyQuaternion(cubieQuat)
              .multiplyScalar(halfU);
            tmpVVec
              .set(basis.v[0], basis.v[1], basis.v[2])
              .applyQuaternion(cubieQuat)
              .multiplyScalar(halfV);

            const s0 = projectPoint(
              tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec),
              focal,
              cx,
              cy
            );
            const s1 = projectPoint(
              tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec),
              focal,
              cx,
              cy
            );
            const s2 = projectPoint(
              tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec),
              focal,
              cx,
              cy
            );
            const s3 = projectPoint(
              tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec),
              focal,
              cx,
              cy
            );
            if (!s0 || !s1 || !s2 || !s3) continue;

            tmpViewDir.copy(camera.position).sub(tmpWorld).normalize();
            tmpHalfVec.copy(lightA).add(tmpViewDir).normalize();
            const specGlow = Math.pow(Math.max(0, tmpNormal.dot(tmpHalfVec)), 18) * 0.5;
            const diffuse =
              0.52 +
              0.4 * Math.max(0, tmpNormal.dot(lightA)) +
              0.16 * Math.max(0, tmpNormal.dot(lightB)) +
              0.12 * Math.max(0, tmpNormal.dot(lightC));
            drawQuad(
              [s0, s1, s2, s3],
              getMetallicShadedColor(mirrorHex, diffuse, specGlow),
              'rgba(18, 20, 24, 0.7)'
            );

            // Subtle linear brushed grain across the quad (s0..s1 vs s3..s2)
            ctx.lineWidth = 0.75;
            for (let b = 0; b < 5; b++) {
              const t = (b + 1) / 6;
              const lx = s0.x + (s3.x - s0.x) * t;
              const ly = s0.y + (s3.y - s0.y) * t;
              const rx = s1.x + (s2.x - s1.x) * t;
              const ry = s1.y + (s2.y - s1.y) * t;
              ctx.strokeStyle =
                b % 2 === 0 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.09)';
              ctx.beginPath();
              ctx.moveTo(lx, ly);
              ctx.lineTo(rx, ry);
              ctx.stroke();
            }
          }
        }

        drawRingSet('front', cubeDepthZ, focal, cx, cy);
        return;
      }

      const halfBox = CUBIE_SIZE / 2;
      const halfSticker = STICKER_SIZE / 2;
      const stickerOffset = CUBIE_SIZE / 2 + 0.012;

      for (const item of sortedCubies) {
        cubiePos.set(item.pos[0], item.pos[1], item.pos[2]);
        cubieEuler.set(item.rot[0], item.rot[1], item.rot[2], 'XYZ');
        cubieQuat.setFromEuler(cubieEuler);

        // Draw visible plastic faces
        for (const face of BOX_FACES) {
          tmpNormal
            .set(face.normal[0], face.normal[1], face.normal[2])
            .applyQuaternion(cubieQuat);
          tmpWorld
            .copy(tmpNormal)
            .multiplyScalar(halfBox)
            .add(cubiePos);
          tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
          tmpNegCenter.copy(tmpCenterCam).negate();

          tmpNormalCam
            .copy(tmpNormal)
            .transformDirection(camera.matrixWorldInverse);
          if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

          tmpUVec
            .set(face.u[0], face.u[1], face.u[2])
            .applyQuaternion(cubieQuat)
            .multiplyScalar(halfBox);
          tmpVVec
            .set(face.v[0], face.v[1], face.v[2])
            .applyQuaternion(cubieQuat)
            .multiplyScalar(halfBox);

          const c0 = projectPoint(
            tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec),
            focal,
            cx,
            cy
          );
          const c1 = projectPoint(
            tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec),
            focal,
            cx,
            cy
          );
          const c2 = projectPoint(
            tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec),
            focal,
            cx,
            cy
          );
          const c3 = projectPoint(
            tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec),
            focal,
            cx,
            cy
          );
          if (!c0 || !c1 || !c2 || !c3) continue;

          const shade =
            0.55 +
            0.35 * Math.max(0, tmpNormal.dot(lightA)) +
            0.18 * Math.max(0, tmpNormal.dot(lightB)) +
            0.12 * Math.max(0, tmpNormal.dot(lightC));
          drawQuad(
            [c0, c1, c2, c3],
            getShadedHex(bodyPalette.rubikPlastic, shade),
            bodyPalette.rubikEdgeStroke
          );
        }

        // Draw visible stickers on top of plastic faces
        for (const sticker of item.cubie.stickers) {
          tmpNormal
            .set(sticker.offset[0], sticker.offset[1], sticker.offset[2])
            .applyQuaternion(cubieQuat);
          tmpWorld
            .copy(tmpNormal)
            .multiplyScalar(stickerOffset)
            .add(cubiePos);
          tmpCenterCam.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
          tmpNegCenter.copy(tmpCenterCam).negate();

          tmpNormalCam
            .copy(tmpNormal)
            .transformDirection(camera.matrixWorldInverse);
          if (tmpNormalCam.dot(tmpNegCenter) <= 0) continue;

          const basis = getBasisForNormal(sticker.offset);
          tmpUVec
            .set(basis.u[0], basis.u[1], basis.u[2])
            .applyQuaternion(cubieQuat)
            .multiplyScalar(halfSticker);
          tmpVVec
            .set(basis.v[0], basis.v[1], basis.v[2])
            .applyQuaternion(cubieQuat)
            .multiplyScalar(halfSticker);

          const s0 = projectPoint(
            tmpCorner.copy(tmpWorld).sub(tmpUVec).sub(tmpVVec),
            focal,
            cx,
            cy
          );
          const s1 = projectPoint(
            tmpCorner.copy(tmpWorld).add(tmpUVec).sub(tmpVVec),
            focal,
            cx,
            cy
          );
          const s2 = projectPoint(
            tmpCorner.copy(tmpWorld).add(tmpUVec).add(tmpVVec),
            focal,
            cx,
            cy
          );
          const s3 = projectPoint(
            tmpCorner.copy(tmpWorld).sub(tmpUVec).add(tmpVVec),
            focal,
            cx,
            cy
          );
          if (!s0 || !s1 || !s2 || !s3) continue;

          const shade =
            0.78 +
            0.22 * Math.max(0, tmpNormal.dot(lightA)) +
            0.1 * Math.max(0, tmpNormal.dot(lightB)) +
            0.06 * Math.max(0, tmpNormal.dot(lightC));
          drawQuad(
            [s0, s1, s2, s3],
            getShadedHex(sticker.color, shade),
            'rgba(0,0,0,0.45)'
          );
        }
      }

      drawRingSet('front', cubeDepthZ, focal, cx, cy);
    };

    const scheduleResizeAndRender = () => {
      queueMicrotask(() => {
        if (disposed) return;
        if (resizeCanvas()) {
          renderScene();
        }
      });
    };

    const resizeObserver = new ResizeObserver(scheduleResizeAndRender);
    resizeObserver.observe(container);
    window.addEventListener('resize', scheduleResizeAndRender);

    const frame = (now: number) => {
      rafId = window.requestAnimationFrame(frame);
      resizeCanvas();
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
      lastTime = now;

      // Detect resetCamera() trigger
      if (resetSignalRef.current !== lastSeenResetSignal) {
        lastSeenResetSignal = resetSignalRef.current;
        resetAnim.startPos.copy(camera.position);
        resetAnim.startTarget.copy(target);
        resetAnim.elapsed = 0;
        resetAnim.active = true;
      }

      if (resetAnim.active) {
        resetAnim.elapsed += dt;
        const t = Math.min(resetAnim.elapsed / resetAnim.duration, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        camera.position.lerpVectors(resetAnim.startPos, resetAnim.endPos, eased);
        target.lerpVectors(resetAnim.startTarget, resetAnim.endTarget, eased);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        if (t >= 1) {
          resetAnim.active = false;
        }
      }

      // Publish live orientation telemetry to OrientationHud & AxisRings
      invQuat.copy(camera.quaternion).invert();
      const camPos = camera.position;
      const dist = Math.hypot(camPos.x, camPos.y, camPos.z) || 1;
      const azimuthDeg = Math.atan2(camPos.x, camPos.z) * RAD2DEG;
      const elevationDeg =
        Math.asin(Math.max(-1, Math.min(1, camPos.y / dist))) * RAD2DEG;
      vecX.set(1, 0, 0).applyQuaternion(invQuat);
      vecY.set(0, 1, 0).applyQuaternion(invQuat);
      vecZ.set(0, 0, 1).applyQuaternion(invQuat);

      orientationSnapshot.xDeg = elevationDeg;
      orientationSnapshot.yDeg = -azimuthDeg;
      orientationSnapshot.zDeg =
        Math.asin(Math.max(-1, Math.min(1, vecX.y))) * RAD2DEG;
      orientationSnapshot.azimuthDeg = azimuthDeg;
      orientationSnapshot.elevationDeg = elevationDeg;
      orientationSnapshot.axisX.x = vecX.x;
      orientationSnapshot.axisX.y = vecX.y;
      orientationSnapshot.axisX.z = vecX.z;
      orientationSnapshot.axisY.x = vecY.x;
      orientationSnapshot.axisY.y = vecY.y;
      orientationSnapshot.axisY.z = vecY.z;
      orientationSnapshot.axisZ.x = vecZ.x;
      orientationSnapshot.axisZ.y = vecZ.y;
      orientationSnapshot.axisZ.z = vecZ.z;
      updateCubeOrientation(orientationSnapshot);

      // Step active rotation controller
      const controller = controllerRef.current;
      if (controller && !controller.isDone) {
        const finished = dynamicSpeedRef.current
          ? controller.update(dt, { speed: speedRef.current })
          : controller.update(dt);
        if (finished) {
          onFinishedRef.current();
        } else {
          for (const [id, t] of controller.getTransforms()) {
            cubieTransforms.set(id, t);
          }
        }
      }

      const pyraController = pyraminxControllerRef?.current;
      if (pyraController && !pyraController.isDone) {
        const pyraFinished = dynamicSpeedRef.current
          ? pyraController.update(dt, { speed: speedRef.current })
          : pyraController.update(dt);
        if (pyraFinished) {
          onPyraminxFinishedRef.current?.();
        } else {
          for (const [id, pose] of pyraController.getPoses()) {
            pyraminxPoses.set(id, pose);
          }
        }
      }

      const gearController = gearControllerRef?.current;
      if (gearController && !gearController.isDone) {
        const gearFinished = dynamicSpeedRef.current
          ? gearController.update(dt, { speed: speedRef.current })
          : gearController.update(dt);
        if (gearFinished) {
          onGearFinishedRef.current?.();
        } else {
          for (const [id, pose] of gearController.getPoses()) {
            gearPoses.set(id, pose);
          }
        }
      }

      const twistyController = twistyControllerRef?.current;
      if (twistyController && !twistyController.isDone) {
        const twistyFinished = dynamicSpeedRef.current
          ? twistyController.update(dt, { speed: speedRef.current })
          : twistyController.update(dt);
        if (twistyFinished) {
          onTwistyFinishedRef.current?.();
        } else {
          for (const [id, pose] of twistyController.getPoses()) {
            twistyPoses.set(id, pose);
          }
        }
      }

      renderScene();
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', scheduleResizeAndRender);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [
    controllerRef,
    cubiesRef,
    dynamicSpeedRef,
    gearControllerRef,
    gearPiecesRef,
    pyraminxControllerRef,
    pyraminxPiecesRef,
    resetSignalRef,
    speedRef,
    twistyControllerRef,
    twistyPiecesRef,
  ]);

  return (
    <div ref={containerRef} className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        data-testid="fallback-cube-canvas"
        data-renderer="sw-3d"
        aria-label="Interactive 3D Rubik's Cube (Software 3D Mode)"
        className="absolute inset-0 block h-full w-full touch-none cursor-grab active:cursor-grabbing"
      />
    </div>
  );
}
