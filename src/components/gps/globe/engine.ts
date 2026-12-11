// The WebGL side of the GPS globe. Framework-free: GnssGlobe.vue owns the DOM
// and feeds this module data; this module owns the renderer, the camera and
// every GPU resource, and releases them in dispose().

import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  CustomBlending,
  DynamicDrawUsage,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  Points,
  RawShaderMaterial,
  RedFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { enuBasis, latLonToVector, lineOfSight, slantRange } from '@/utils/gnss';
import {
  beamFragmentShader,
  beamVertexShader,
  planetFragmentShader,
  planetVertexShader,
  satelliteFragmentShader,
  satelliteVertexShader,
} from './shaders';

export type Rgb = [number, number, number];
export type GlobeQuality = 'high' | 'medium' | 'low';

export interface GlobePalette {
  space: Rgb;
  ocean: Rgb;
  land: Rgb;
  line: Rgb;
  atmosphere: Rgb;
  beacon: Rgb;
}

export interface GlobeSatellite {
  key: string;
  azimuth: number;
  elevation: number;
  orbitRadius: number;
  color: Rgb;
  /** 0..1 signal level; drives marker size and beam brightness. */
  strength: number;
  style: 'used' | 'view' | 'unknown';
}

export interface GlobeReceiver {
  latitude: number;
  longitude: number;
  /** True when the position is configured or estimated rather than a live fix. */
  approximate: boolean;
}

export interface GlobeLabel {
  key: string;
  x: number;
  y: number;
  visible: boolean;
  /** Set near the right edge: the label belongs on the left of its marker. */
  flip: boolean;
}

export interface GlobeCallbacks {
  /** Screen positions for the HTML labels, in CSS pixels relative to the stage. */
  onLabels?: (satellites: readonly GlobeLabel[], receiver: Readonly<GlobeLabel>) => void;
  onHover?: (key: string | null) => void;
  onSelect?: (key: string | null) => void;
  /** The user scrolled over the globe without the zoom modifier. */
  onZoomHint?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface GlobeOptions {
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  landTextureUrl: string;
  quality: GlobeQuality | 'auto';
  reducedMotion: boolean;
  coarsePointer: boolean;
  callbacks: GlobeCallbacks;
}

export interface GlobeEngine {
  setSatellites(satellites: readonly GlobeSatellite[]): void;
  setReceiver(receiver: GlobeReceiver | null): void;
  setSun(direction: readonly [number, number, number]): void;
  setPalette(palette: GlobePalette): void;
  setTrueScale(enabled: boolean): void;
  setSelected(key: string | null): void;
  setHovered(key: string | null): void;
  /** In immersive mode one finger orbits freely and the wheel always zooms. */
  setImmersive(enabled: boolean): void;
  setReducedMotion(enabled: boolean): void;
  /** Pause rendering while the globe is off screen or the tab is hidden. */
  setActive(active: boolean): void;
  zoomBy(factor: number): void;
  rotateBy(theta: number, phi: number): void;
  resetView(): void;
  dispose(): void;
}

const DEG = Math.PI / 180;
const FOV = 38;
const MAX_SATELLITES = 96;
const RECEIVER_LABEL_WIDTH = 150;
/** In the compact view every sightline is drawn at this fraction of its true length. */
const COMPACT_RANGE_SCALE = 0.34;
/** Angular radius of the ground area from which a GPS-altitude satellite is visible. */
const FOOTPRINT_ANGLE = Math.acos(1 / 4.169);

const QUALITY_ORDER: GlobeQuality[] = ['low', 'medium', 'high'];
const QUALITY: Record<GlobeQuality, { steps: number; lightSteps: number; pixelRatio: number }> = {
  high: { steps: 8, lightSteps: 3, pixelRatio: 2 },
  medium: { steps: 5, lightSteps: 2, pixelRatio: 1.5 },
  low: { steps: 0, lightSteps: 1, pixelRatio: 1 },
};

interface SatelliteState {
  key: string;
  azimuth: number;
  elevation: number;
  targetAzimuth: number;
  targetElevation: number;
  orbitRadius: number;
  color: Rgb;
  strength: number;
  targetStrength: number;
  style: number;
  alpha: number;
  targetAlpha: number;
  phase: number;
  position: Vector3;
  label: GlobeLabel;
  priority: number;
}

const STYLE_CODE = { view: 0, used: 1, unknown: 2 } as const;

const shortestAngle = (from: number, to: number) => {
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function createGlobeEngine(options: GlobeOptions): GlobeEngine {
  const { canvas, stage, callbacks } = options;

  const renderer = new WebGLRenderer({
    canvas,
    alpha: false,
    antialias: false,
    depth: true,
    stencil: false,
    powerPreference: 'default',
  });
  renderer.setClearColor(0x000000, 1);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.05, 200);

  // ── Planet: one full-screen triangle, ray traced in the fragment shader ────
  const planetGeometry = new BufferGeometry();
  planetGeometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const planetUniforms = {
    uCamPos: { value: new Vector3() },
    uCamRight: { value: new Vector3() },
    uCamUp: { value: new Vector3() },
    uCamFwd: { value: new Vector3() },
    uTan: { value: new Vector2(1, 1) },
    uSun: { value: new Vector3(1, 0.2, 0.3).normalize() },
    uTime: { value: 0 },
    uLand: { value: null as Texture | null },
    uLandReady: { value: 0 },
    uSteps: { value: 8 },
    uLightSteps: { value: 3 },
    uSpace: { value: new Vector3(0.01, 0.015, 0.03) },
    uOcean: { value: new Vector3(0.03, 0.08, 0.16) },
    uLandColor: { value: new Vector3(0.1, 0.2, 0.25) },
    uLine: { value: new Vector3(0.4, 0.7, 1) },
    uAtmo: { value: new Vector3(0.4, 0.7, 1) },
    uBeacon: { value: new Vector3(0.3, 1, 0.5) },
    uReceiver: { value: new Vector3(1, 0, 0) },
    uReceiverEast: { value: new Vector3(0, 0, -1) },
    uReceiverNorth: { value: new Vector3(0, 1, 0) },
    uReceiverOn: { value: 0 },
    uFootprint: { value: FOOTPRINT_ANGLE },
  };
  const planetMaterial = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: planetVertexShader,
    fragmentShader: planetFragmentShader,
    uniforms: planetUniforms,
    depthTest: false,
    depthWrite: false,
  });
  const planet = new Mesh(planetGeometry, planetMaterial);
  planet.frustumCulled = false;
  planet.renderOrder = -1;
  scene.add(planet);

  // Depth-only sphere so markers and beams behind the planet are hidden.
  const occluderGeometry = new SphereGeometry(0.994, 48, 32);
  const occluderMaterial = new MeshBasicMaterial({ colorWrite: false });
  const occluder = new Mesh(occluderGeometry, occluderMaterial);
  scene.add(occluder);

  // ── Sightlines ─────────────────────────────────────────────────────────────
  const beamCapacity = MAX_SATELLITES * 2;
  const beamGeometry = new InstancedBufferGeometry();
  beamGeometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3),
  );
  beamGeometry.setIndex([0, 1, 2, 2, 1, 3]);
  const beamStart = new InstancedBufferAttribute(new Float32Array(beamCapacity * 3), 3);
  const beamEnd = new InstancedBufferAttribute(new Float32Array(beamCapacity * 3), 3);
  const beamColor = new InstancedBufferAttribute(new Float32Array(beamCapacity * 3), 3);
  const beamLook = new InstancedBufferAttribute(new Float32Array(beamCapacity * 4), 4);
  for (const attribute of [beamStart, beamEnd, beamColor, beamLook]) {
    attribute.setUsage(DynamicDrawUsage);
  }
  beamGeometry.setAttribute('aStart', beamStart);
  beamGeometry.setAttribute('aEnd', beamEnd);
  beamGeometry.setAttribute('aColor', beamColor);
  beamGeometry.setAttribute('aLook', beamLook);
  beamGeometry.instanceCount = 0;
  const beamUniforms = {
    uResolution: { value: new Vector2(1, 1) },
    uPixelRatio: { value: 1 },
    uTime: { value: 0 },
  };
  const beamMaterial = new ShaderMaterial({
    vertexShader: beamVertexShader,
    fragmentShader: beamFragmentShader,
    uniforms: beamUniforms,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
  const beams = new Mesh(beamGeometry, beamMaterial);
  beams.frustumCulled = false;
  beams.renderOrder = 1;
  scene.add(beams);

  // ── Satellite markers ──────────────────────────────────────────────────────
  const pointCapacity = MAX_SATELLITES * 2;
  const pointGeometry = new BufferGeometry();
  const pointPosition = new BufferAttribute(new Float32Array(pointCapacity * 3), 3);
  const pointColor = new BufferAttribute(new Float32Array(pointCapacity * 3), 3);
  const pointLook = new BufferAttribute(new Float32Array(pointCapacity * 4), 4);
  for (const attribute of [pointPosition, pointColor, pointLook]) {
    attribute.setUsage(DynamicDrawUsage);
  }
  pointGeometry.setAttribute('position', pointPosition);
  pointGeometry.setAttribute('aColor', pointColor);
  pointGeometry.setAttribute('aLook', pointLook);
  pointGeometry.setDrawRange(0, 0);
  const pointUniforms = { uPixelRatio: { value: 1 } };
  const pointMaterial = new ShaderMaterial({
    vertexShader: satelliteVertexShader,
    fragmentShader: satelliteFragmentShader,
    uniforms: pointUniforms,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const points = new Points(pointGeometry, pointMaterial);
  points.frustumCulled = false;
  points.renderOrder = 2;
  scene.add(points);

  // ── State ──────────────────────────────────────────────────────────────────
  let disposed = false;
  let contextLost = false;
  let active = true;
  let immersive = false;
  let reducedMotion = options.reducedMotion;
  let frameHandle = 0;
  let lastFrameTime = 0;
  let lastRenderTime = 0;
  let clock = 0;
  let dirty = true;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;

  let quality: GlobeQuality =
    options.quality === 'auto'
      ? options.coarsePointer &&
        ((navigator.hardwareConcurrency ?? 8) <= 4 ||
          ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4)
        ? 'medium'
        : 'high'
      : options.quality;
  // In auto mode a short timed burst after start steps quality down on slow GPUs.
  const benchmark = {
    enabled: options.quality === 'auto',
    frames: 0,
    startedAt: 0,
    attempts: 0,
  };

  const satellites = new Map<string, SatelliteState>();
  let receiver: GlobeReceiver | null = null;
  const receiverVector = new Vector3(1, 0, 0);
  const receiverLabel: GlobeLabel = { key: 'receiver', x: 0, y: 0, visible: false, flip: false };
  let selectedKey: string | null = null;
  let hoveredKey: string | null = null;
  const labelList: GlobeLabel[] = [];

  let rangeScale = COMPACT_RANGE_SCALE;
  let rangeScaleGoal = COMPACT_RANGE_SCALE;

  // Orbit camera: spherical coordinates around `target`, each easing to a goal.
  const view = { theta: 0.4, phi: 0.3, distance: 6, target: new Vector3() };
  const goal = { theta: 0.4, phi: 0.3, distance: 6, target: new Vector3() };
  let homeDistance = 6;
  const fitDirection = new Vector3();
  const fitRight = new Vector3();
  const fitUp = new Vector3();
  const fitPoints: Vector3[] = [];
  let userMovedCamera = false;
  let idleSpin = true;

  const scratch = new Vector3();
  const scratch2 = new Vector3();

  // ── Geometry helpers ───────────────────────────────────────────────────────
  const placeSatellite = (
    out: Vector3,
    azimuth: number,
    elevation: number,
    orbitRadius: number,
    scale: number,
  ) => {
    if (!receiver) return out.set(0, 0, 0);
    const direction = lineOfSight(receiver.latitude, receiver.longitude, azimuth, elevation);
    const range = slantRange(elevation, orbitRadius) * scale;
    return out.set(
      receiverVector.x + direction[0] * range,
      receiverVector.y + direction[1] * range,
      receiverVector.z + direction[2] * range,
    );
  };

  /**
   * The opening view. The camera sits on the equator side of the receiver, so
   * the receiver rides high on the globe and its sky opens toward the top of
   * the frame. Distance and aim are then solved so the satellites, the
   * receiver and the upper part of the planet fill the area the overlays
   * leave free. The far side of the planet is allowed to run off the bottom.
   */
  const computeHome = () => {
    const home = { theta: goal.theta, phi: 18 * DEG, distance: 3.6, target: new Vector3() };
    if (!receiver || width < 2 || height < 2) return home;
    const trueScale = rangeScaleGoal > 0.9;
    home.theta = (receiver.longitude + 14) * DEG;
    home.phi = clamp(receiver.latitude - (trueScale ? 40 : 50), -78, 78) * DEG;

    const cosPhi = Math.cos(home.phi);
    fitDirection.set(cosPhi * Math.cos(home.theta), Math.sin(home.phi), -cosPhi * Math.sin(home.theta));
    fitRight.set(fitDirection.z, 0, -fitDirection.x).normalize();
    fitUp.crossVectors(fitDirection, fitRight);

    let count = 0;
    const add = (x: number, y: number, z: number) => {
      if (count === fitPoints.length) fitPoints.push(new Vector3());
      fitPoints[count++].set(x, y, z);
    };
    add(receiverVector.x, receiverVector.y, receiverVector.z);
    for (const satellite of satellites.values()) {
      if (satellite.targetAlpha === 0) continue;
      placeSatellite(
        scratch,
        satellite.targetAzimuth,
        satellite.targetElevation,
        satellite.orbitRadius,
        rangeScaleGoal,
      );
      add(scratch.x, scratch.y, scratch.z);
    }
    // The planet's outline, minus the part that may be cropped.
    for (let step = 0; step < 24; step += 1) {
      const angle = step * 15 * DEG;
      const sine = Math.sin(angle);
      if (sine < -0.42) continue;
      const cosine = Math.cos(angle);
      add(
        fitRight.x * cosine + fitUp.x * sine,
        fitRight.y * cosine + fitUp.y * sine,
        fitRight.z * cosine + fitUp.z * sine,
      );
    }

    const narrow = width < 560;
    // The right side also has to hold the controls and a label beside the last satellite.
    const insetLeft = Math.min((narrow ? 16 : 30) / width, 0.2) * 2;
    const insetRight = Math.min((narrow ? 46 : 84) / width, 0.25) * 2;
    const insetTop = Math.min(56 / height, 0.22) * 2;
    const insetBottom = Math.min(84 / height, 0.3) * 2;
    const left = -1 + insetLeft;
    const right = 1 - insetRight;
    const bottom = -1 + insetBottom;
    const top = 1 - insetTop;
    const tanY = Math.tan((FOV / 2) * DEG);
    const tanX = tanY * (width / height);

    let distance = 6;
    const box = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    const measure = () => {
      box.minX = box.minY = Infinity;
      box.maxX = box.maxY = -Infinity;
      for (let index = 0; index < count; index += 1) {
        scratch.copy(fitPoints[index]).sub(home.target).addScaledVector(fitDirection, -distance);
        const depth = Math.max(-scratch.dot(fitDirection), 0.05);
        const x = scratch.dot(fitRight) / (depth * tanX);
        const y = scratch.dot(fitUp) / (depth * tanY);
        box.minX = Math.min(box.minX, x);
        box.maxX = Math.max(box.maxX, x);
        box.minY = Math.min(box.minY, y);
        box.maxY = Math.max(box.maxY, y);
      }
    };
    for (let pass = 0; pass < 6; pass += 1) {
      measure();
      const scale = Math.max((box.maxX - box.minX) / (right - left), (box.maxY - box.minY) / (top - bottom));
      distance = clamp(distance * scale, 1.6, 60);
      measure();
      home.target
        .addScaledVector(fitRight, ((box.minX + box.maxX) / 2 - (left + right) / 2) * tanX * distance)
        .addScaledVector(fitUp, ((box.minY + box.maxY) / 2 - (bottom + top) / 2) * tanY * distance);
    }
    home.distance = distance;
    return home;
  };

  const applyHome = (snap: boolean) => {
    const home = computeHome();
    homeDistance = home.distance;
    // Take the short way round rather than unwinding accumulated turns.
    goal.theta = view.theta + shortestAngle(view.theta / DEG, home.theta / DEG) * DEG;
    goal.phi = home.phi;
    goal.distance = home.distance;
    goal.target.copy(home.target);
    if (snap) {
      view.theta = goal.theta;
      view.phi = goal.phi;
      view.distance = goal.distance;
      view.target.copy(goal.target);
    }
    dirty = true;
  };

  const applyQuality = () => {
    const settings = QUALITY[quality];
    planetUniforms.uSteps.value = settings.steps;
    planetUniforms.uLightSteps.value = settings.lightSteps;
    resize(true);
  };

  function resize(force = false) {
    const rect = stage.getBoundingClientRect();
    const nextWidth = Math.floor(rect.width);
    const nextHeight = Math.floor(rect.height);
    const nextRatio = Math.min(window.devicePixelRatio || 1, QUALITY[quality].pixelRatio);
    if (nextWidth < 2 || nextHeight < 2) {
      width = 0;
      height = 0;
      return;
    }
    if (!force && nextWidth === width && nextHeight === height && nextRatio === pixelRatio) return;
    const firstSize = width === 0;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = nextRatio;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const tanHalf = Math.tan((FOV / 2) * DEG);
    planetUniforms.uTan.value.set(tanHalf * camera.aspect, tanHalf);
    beamUniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
    beamUniforms.uPixelRatio.value = pixelRatio;
    pointUniforms.uPixelRatio.value = pixelRatio;
    if (!userMovedCamera) applyHome(firstSize);
    dirty = true;
  }

  // ── Per-frame work ─────────────────────────────────────────────────────────
  const updateCamera = (ease: number) => {
    view.theta += (goal.theta - view.theta) * ease;
    view.phi += (goal.phi - view.phi) * ease;
    view.distance += (goal.distance - view.distance) * ease;
    view.target.lerp(goal.target, ease);
    const cosPhi = Math.cos(view.phi);
    camera.position.set(
      view.target.x + view.distance * cosPhi * Math.cos(view.theta),
      view.target.y + view.distance * Math.sin(view.phi),
      view.target.z - view.distance * cosPhi * Math.sin(view.theta),
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(view.target);
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    planetUniforms.uCamPos.value.copy(camera.position);
    planetUniforms.uCamRight.value.set(e[0], e[1], e[2]);
    planetUniforms.uCamUp.value.set(e[4], e[5], e[6]);
    planetUniforms.uCamFwd.value.set(-e[8], -e[9], -e[10]);
    return (
      Math.abs(goal.theta - view.theta) > 1e-4 ||
      Math.abs(goal.phi - view.phi) > 1e-4 ||
      Math.abs(goal.distance - view.distance) > 1e-3 ||
      view.target.distanceToSquared(goal.target) > 1e-6
    );
  };

  /** True when the planet hides `point` from the camera. */
  const hiddenByPlanet = (point: Vector3) => {
    scratch2.copy(point).sub(camera.position);
    const length = scratch2.length();
    scratch2.divideScalar(length || 1);
    const b = camera.position.dot(scratch2);
    const c = camera.position.lengthSq() - 0.98;
    const h = b * b - c;
    if (h < 0) return false;
    const near = -b - Math.sqrt(h);
    return near > 0 && near < length - 0.02;
  };

  const project = (point: Vector3, label: GlobeLabel) => {
    scratch.copy(point).project(camera);
    label.x = (scratch.x * 0.5 + 0.5) * width;
    label.y = (-scratch.y * 0.5 + 0.5) * height;
    return scratch.z < 1 && scratch.x > -1.05 && scratch.x < 1.05 && scratch.y > -1.05 && scratch.y < 1.05;
  };

  const updateSatellites = (ease: number, fade: number) => {
    let moving = false;
    let pointCount = 0;
    let beamCount = 0;
    const trueScaleAmount = clamp(
      (rangeScale - COMPACT_RANGE_SCALE) / (1 - COMPACT_RANGE_SCALE),
      0,
      1,
    );
    const groundAlpha = clamp((trueScaleAmount - 0.6) / 0.4, 0, 1);

    for (const [key, satellite] of satellites) {
      const azimuthDelta = shortestAngle(satellite.azimuth, satellite.targetAzimuth);
      const elevationDelta = satellite.targetElevation - satellite.elevation;
      const alphaDelta = satellite.targetAlpha - satellite.alpha;
      satellite.azimuth += azimuthDelta * ease;
      satellite.elevation += elevationDelta * ease;
      satellite.strength += (satellite.targetStrength - satellite.strength) * ease;
      satellite.alpha += alphaDelta * fade;
      if (Math.abs(azimuthDelta) > 0.01 || Math.abs(elevationDelta) > 0.01 || Math.abs(alphaDelta) > 0.01) {
        moving = true;
      }
      if (satellite.targetAlpha === 0 && satellite.alpha < 0.02) {
        satellites.delete(key);
        if (hoveredKey === key) {
          hoveredKey = null;
          callbacks.onHover?.(null);
        }
        continue;
      }
      if (!receiver || pointCount >= pointCapacity - 1 || beamCount >= beamCapacity - 1) continue;

      placeSatellite(
        satellite.position,
        satellite.azimuth,
        satellite.elevation,
        satellite.orbitRadius,
        rangeScale,
      );
      const { position, color } = satellite;
      const emphasised = key === selectedKey || key === hoveredKey;
      const dimmed = selectedKey !== null && !emphasised ? 0.45 : 1;
      const size = (satellite.style === 2 ? 14 : 15 + satellite.strength * 13) * (emphasised ? 1.45 : 1);

      pointPosition.setXYZ(pointCount, position.x, position.y, position.z);
      pointColor.setXYZ(pointCount, color[0], color[1], color[2]);
      pointLook.setXYZW(pointCount, size, satellite.style, satellite.alpha * dimmed, key === selectedKey ? 1 : 0);
      pointCount += 1;

      beamStart.setXYZ(beamCount, position.x, position.y, position.z);
      beamEnd.setXYZ(beamCount, receiverVector.x, receiverVector.y, receiverVector.z);
      beamColor.setXYZ(beamCount, color[0], color[1], color[2]);
      beamLook.setXYZW(
        beamCount,
        emphasised ? 1 : satellite.strength,
        satellite.style === 1 || emphasised ? 1 : 0,
        satellite.phase,
        satellite.alpha * dimmed * (emphasised ? 1.6 : 1),
      );
      beamCount += 1;

      if (groundAlpha > 0.01) {
        // True scale only: the point on the ground directly beneath the satellite.
        scratch.copy(position).normalize();
        pointPosition.setXYZ(pointCount, scratch.x * 1.004, scratch.y * 1.004, scratch.z * 1.004);
        pointColor.setXYZ(pointCount, color[0], color[1], color[2]);
        pointLook.setXYZW(pointCount, 6, 3, satellite.alpha * groundAlpha * dimmed * 0.9, 0);
        pointCount += 1;
        beamStart.setXYZ(beamCount, position.x, position.y, position.z);
        beamEnd.setXYZ(beamCount, scratch.x, scratch.y, scratch.z);
        beamColor.setXYZ(beamCount, color[0], color[1], color[2]);
        beamLook.setXYZW(beamCount, 0, 0, 0, satellite.alpha * groundAlpha * dimmed * 0.7);
        beamCount += 1;
      }
    }

    pointGeometry.setDrawRange(0, pointCount);
    beamGeometry.instanceCount = beamCount;
    pointPosition.needsUpdate = true;
    pointColor.needsUpdate = true;
    pointLook.needsUpdate = true;
    beamStart.needsUpdate = true;
    beamEnd.needsUpdate = true;
    beamColor.needsUpdate = true;
    beamLook.needsUpdate = true;
    return moving;
  };

  const LABEL_WIDTH = 38;
  const LABEL_HEIGHT = 17;
  const LABEL_GAP = 10;
  /** Left edge of a label's box, which sits beside its marker. */
  const labelLeft = (label: GlobeLabel) =>
    label.flip ? label.x - LABEL_GAP - LABEL_WIDTH : label.x + LABEL_GAP;
  const updateLabels = () => {
    if (!callbacks.onLabels) return;
    labelList.length = 0;
    const ordered: SatelliteState[] = [];
    for (const satellite of satellites.values()) {
      const label = satellite.label;
      const onScreen = receiver !== null && satellite.alpha > 0.4 && project(satellite.position, label);
      label.visible = onScreen && !hiddenByPlanet(satellite.position);
      label.flip = label.x > width - 96;
      satellite.priority =
        (satellite.key === selectedKey ? 1000 : 0) +
        (satellite.key === hoveredKey ? 500 : 0) +
        (satellite.style === 1 ? 100 : 0) +
        satellite.strength * 50;
      labelList.push(label);
      if (label.visible) ordered.push(satellite);
    }
    if (receiver) {
      scratch2.copy(receiverVector);
      const onScreen = project(scratch2, receiverLabel);
      scratch2.copy(receiverVector).multiplyScalar(1.02);
      receiverLabel.visible = onScreen && !hiddenByPlanet(scratch2);
      receiverLabel.flip = receiverLabel.x > width - 150;
    } else {
      receiverLabel.visible = false;
    }
    const receiverLeft = receiverLabel.flip
      ? receiverLabel.x - LABEL_GAP - RECEIVER_LABEL_WIDTH
      : receiverLabel.x + LABEL_GAP;
    // Greedy declutter: the most important label keeps its place, later ones yield.
    ordered.sort((a, b) => b.priority - a.priority);
    for (let i = 0; i < ordered.length; i += 1) {
      const candidate = ordered[i].label;
      const left = labelLeft(candidate);
      if (
        receiverLabel.visible &&
        ordered[i].priority < 500 &&
        left < receiverLeft + RECEIVER_LABEL_WIDTH &&
        left + LABEL_WIDTH > receiverLeft &&
        Math.abs(receiverLabel.y - candidate.y) < LABEL_HEIGHT + 3
      ) {
        candidate.visible = false;
        continue;
      }
      for (let j = 0; j < i; j += 1) {
        const placed = ordered[j].label;
        if (
          placed.visible &&
          Math.abs(labelLeft(placed) - left) < LABEL_WIDTH &&
          Math.abs(placed.y - candidate.y) < LABEL_HEIGHT
        ) {
          candidate.visible = false;
          break;
        }
      }
    }
    callbacks.onLabels(labelList, receiverLabel);
  };

  const stepBenchmark = (now: number, interval: number) => {
    if (!benchmark.enabled || document.visibilityState !== 'visible') return;
    if (interval > 250) {
      benchmark.frames = 0;
      return;
    }
    benchmark.frames += 1;
    if (benchmark.frames === 8) benchmark.startedAt = now;
    if (benchmark.frames < 28) return;
    const average = (now - benchmark.startedAt) / 20;
    benchmark.frames = 0;
    benchmark.attempts += 1;
    const index = QUALITY_ORDER.indexOf(quality);
    const drop = average > 36 ? 2 : average > 23 ? 1 : 0;
    if (drop > 0 && index > 0) {
      quality = QUALITY_ORDER[Math.max(0, index - drop)];
      applyQuality();
    }
    if (drop === 0 || quality === 'low' || benchmark.attempts >= 3) benchmark.enabled = false;
  };

  const frame = (now: number) => {
    frameHandle = 0;
    if (disposed || contextLost || !active) return;
    frameHandle = window.requestAnimationFrame(frame);
    if (width === 0) {
      resize();
      if (width === 0) return;
    }
    const interval = lastFrameTime ? now - lastFrameTime : 16;
    lastFrameTime = now;
    const dt = Math.min(interval, 100) / 1000;

    // Idle animation (pulses, twinkle) runs at 30 fps; interaction runs at full rate.
    const ambient = !reducedMotion;
    const benchmarking = benchmark.enabled;
    if (!dirty && !benchmarking && (!ambient || now - lastRenderTime < 33)) return;

    if (ambient) clock += dt;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
    const fade = reducedMotion ? 1 : 1 - Math.exp(-dt * 5);

    if (idleSpin && !receiver && !reducedMotion) goal.theta += dt * 0.08;
    const scaleDelta = rangeScaleGoal - rangeScale;
    rangeScale += scaleDelta * (reducedMotion ? 1 : 1 - Math.exp(-dt * 4));
    const scaling = Math.abs(scaleDelta) > 1e-3;
    const cameraMoving = updateCamera(ease);
    const satellitesMoving = updateSatellites(ease, fade);

    planetUniforms.uTime.value = clock;
    beamUniforms.uTime.value = clock;
    renderer.render(scene, camera);
    updateLabels();
    lastRenderTime = now;
    dirty = cameraMoving || satellitesMoving || scaling;
    if (benchmarking) stepBenchmark(now, interval);
  };

  const start = () => {
    if (frameHandle || disposed || contextLost || !active) return;
    lastFrameTime = 0;
    frameHandle = window.requestAnimationFrame(frame);
  };
  const stop = () => {
    if (frameHandle) window.cancelAnimationFrame(frameHandle);
    frameHandle = 0;
  };

  // ── Input ──────────────────────────────────────────────────────────────────
  const pointers = new Map<number, { x: number; y: number }>();
  let dragDistance = 0;
  let pinchDistance = 0;
  let downAt = 0;

  const markUserCamera = () => {
    userMovedCamera = true;
    idleSpin = false;
    dirty = true;
  };

  const rotateBy = (theta: number, phi: number) => {
    goal.theta += theta;
    goal.phi = clamp(goal.phi + phi, -85 * DEG, 85 * DEG);
    markUserCamera();
  };

  const zoomBy = (factor: number) => {
    goal.distance = clamp(goal.distance * factor, 1.5, Math.max(homeDistance * 2.2, 8));
    markUserCamera();
  };

  const pick = (clientX: number, clientY: number, radius: number): string | null => {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: string | null = null;
    let bestDistance = radius;
    for (const satellite of satellites.values()) {
      if (satellite.targetAlpha === 0) continue;
      // Screen position is refreshed every rendered frame; hidden satellites are not pickable.
      if (hiddenByPlanet(satellite.position)) continue;
      const distance = Math.hypot(satellite.label.x - x, satellite.label.y - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = satellite.key;
      }
    }
    return best;
  };

  const setHover = (key: string | null) => {
    if (key === hoveredKey) return;
    hoveredKey = key;
    canvas.style.cursor = key ? 'pointer' : '';
    dirty = true;
    callbacks.onHover?.(key);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      dragDistance = 0;
      downAt = event.timeStamp;
    }
    pinchDistance = 0;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Capture is a convenience; dragging still works without it.
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      if (event.pointerType === 'mouse') setHover(pick(event.clientX, event.clientY, 16));
      return;
    }
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    previous.x = event.clientX;
    previous.y = event.clientY;
    dragDistance += Math.abs(dx) + Math.abs(dy);
    const scale = (2.4 / Math.max(height, 1)) * clamp(view.distance / homeDistance, 0.35, 1.2);

    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDistance > 0 && distance > 0) zoomBy(pinchDistance / distance);
      pinchDistance = distance;
      rotateBy(-dx * scale * 0.5, 0);
      return;
    }
    // On a touch screen outside immersive mode, vertical movement belongs to
    // the page (touch-action: pan-y); a horizontal drag spins the globe.
    const freeOrbit = event.pointerType !== 'touch' || immersive;
    rotateBy(-dx * scale, freeOrbit ? dy * scale : 0);
  };

  const onPointerUp = (event: PointerEvent) => {
    const tracked = pointers.delete(event.pointerId);
    pinchDistance = 0;
    if (!tracked || pointers.size > 0) return;
    if (event.type === 'pointerup' && dragDistance < 8 && event.timeStamp - downAt < 600) {
      const key = pick(event.clientX, event.clientY, event.pointerType === 'mouse' ? 18 : 30);
      callbacks.onSelect?.(key);
    }
  };

  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && !pointers.has(event.pointerId)) setHover(null);
  };

  const onWheel = (event: WheelEvent) => {
    // Plain scrolling stays with the page. Zoom needs Ctrl or Cmd (which is
    // also how a trackpad pinch arrives), or immersive mode.
    if (!immersive && !event.ctrlKey && !event.metaKey) {
      callbacks.onZoomHint?.();
      return;
    }
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    zoomBy(Math.exp(clamp(delta, -120, 120) * (event.ctrlKey ? 0.008 : 0.0016)));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = 8 * DEG;
    switch (event.key) {
      case 'ArrowLeft':
        rotateBy(-step, 0);
        break;
      case 'ArrowRight':
        rotateBy(step, 0);
        break;
      case 'ArrowUp':
        rotateBy(0, step);
        break;
      case 'ArrowDown':
        rotateBy(0, -step);
        break;
      case '+':
      case '=':
        zoomBy(0.85);
        break;
      case '-':
      case '_':
        zoomBy(1 / 0.85);
        break;
      case '0':
      case 'Home':
        resetView();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stop();
    callbacks.onContextLost?.();
  };
  const onContextRestored = () => {
    contextLost = false;
    dirty = true;
    resize(true);
    start();
    callbacks.onContextRestored?.();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const resizeObserver = new ResizeObserver(() => {
    resize();
    start();
  });
  resizeObserver.observe(stage);

  let landTexture: Texture | null = null;
  new TextureLoader().load(options.landTextureUrl, (texture) => {
    if (disposed) {
      texture.dispose();
      return;
    }
    texture.colorSpace = NoColorSpace;
    texture.format = RedFormat;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    landTexture = texture;
    planetUniforms.uLand.value = texture;
    planetUniforms.uLandReady.value = 1;
    dirty = true;
  });

  function resetView() {
    userMovedCamera = false;
    idleSpin = true;
    applyHome(false);
  }

  applyQuality();
  start();

  return {
    setSatellites(list) {
      const seen = new Set<string>();
      for (const input of list) {
        if (seen.size >= MAX_SATELLITES) break;
        seen.add(input.key);
        const existing = satellites.get(input.key);
        if (existing) {
          existing.targetAzimuth = input.azimuth;
          existing.targetElevation = input.elevation;
          existing.orbitRadius = input.orbitRadius;
          existing.color = input.color;
          existing.targetStrength = input.strength;
          existing.style = STYLE_CODE[input.style];
          existing.targetAlpha = 1;
        } else {
          satellites.set(input.key, {
            key: input.key,
            azimuth: input.azimuth,
            elevation: input.elevation,
            targetAzimuth: input.azimuth,
            targetElevation: input.elevation,
            orbitRadius: input.orbitRadius,
            color: input.color,
            strength: input.strength,
            targetStrength: input.strength,
            style: STYLE_CODE[input.style],
            alpha: 0,
            targetAlpha: 1,
            phase: Math.random(),
            position: new Vector3(),
            label: { key: input.key, x: 0, y: 0, visible: false, flip: false },
            priority: 0,
          });
        }
      }
      for (const [key, satellite] of satellites) {
        if (!seen.has(key)) satellite.targetAlpha = 0;
      }
      if (!userMovedCamera) applyHome(false);
      dirty = true;
      start();
    },

    setReceiver(next) {
      const moved =
        !receiver ||
        !next ||
        Math.abs(receiver.latitude - next.latitude) > 1e-6 ||
        Math.abs(receiver.longitude - next.longitude) > 1e-6;
      receiver = next;
      if (next) {
        const up = latLonToVector(next.latitude, next.longitude);
        const basis = enuBasis(next.latitude, next.longitude);
        receiverVector.set(up[0], up[1], up[2]);
        planetUniforms.uReceiver.value.copy(receiverVector);
        planetUniforms.uReceiverEast.value.set(basis.east[0], basis.east[1], basis.east[2]);
        planetUniforms.uReceiverNorth.value.set(basis.north[0], basis.north[1], basis.north[2]);
        planetUniforms.uReceiverOn.value = next.approximate ? 0.5 : 1;
      } else {
        planetUniforms.uReceiverOn.value = 0;
      }
      // Frame the receiver when it first appears; afterwards only follow it
      // if the user has not taken the camera.
      if (moved && !userMovedCamera) applyHome(false);
      dirty = true;
      start();
    },

    setSun(direction) {
      planetUniforms.uSun.value.set(direction[0], direction[1], direction[2]).normalize();
      dirty = true;
    },

    setPalette(palette) {
      planetUniforms.uSpace.value.fromArray(palette.space);
      planetUniforms.uOcean.value.fromArray(palette.ocean);
      planetUniforms.uLandColor.value.fromArray(palette.land);
      planetUniforms.uLine.value.fromArray(palette.line);
      planetUniforms.uAtmo.value.fromArray(palette.atmosphere);
      planetUniforms.uBeacon.value.fromArray(palette.beacon);
      dirty = true;
    },

    setTrueScale(enabled) {
      rangeScaleGoal = enabled ? 1 : COMPACT_RANGE_SCALE;
      // Changing scale always reframes: the old camera no longer fits the scene.
      userMovedCamera = false;
      applyHome(false);
      start();
    },

    setSelected(key) {
      selectedKey = key;
      dirty = true;
    },

    setHovered(key) {
      hoveredKey = key;
      dirty = true;
    },

    setImmersive(enabled) {
      immersive = enabled;
    },

    setReducedMotion(enabled) {
      reducedMotion = enabled;
      dirty = true;
    },

    setActive(next) {
      if (active === next) return;
      active = next;
      if (active) {
        dirty = true;
        start();
      } else {
        stop();
      }
    },

    zoomBy,
    rotateBy,
    resetView,

    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      canvas.style.cursor = '';
      satellites.clear();
      planetGeometry.dispose();
      planetMaterial.dispose();
      occluderGeometry.dispose();
      occluderMaterial.dispose();
      beamGeometry.dispose();
      beamMaterial.dispose();
      pointGeometry.dispose();
      pointMaterial.dispose();
      landTexture?.dispose();
      // iOS Safari keeps a context on its books until it is explicitly lost;
      // dispose() alone lets contexts pile up across page visits.
      renderer.forceContextLoss();
      renderer.dispose();
    },
  };
}
