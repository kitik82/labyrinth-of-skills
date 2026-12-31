import * as THREE from 'three';
import type {
  RealtimeState,
  RtEvent,
  RtHazardPool,
  RtProjectile,
  RtProjectileKind,
  RtSlashArc,
  RtTelegraph,
} from '../core/realtime/types.ts';
import type { PBRTextureBank } from './textures.ts';
import { aimAngleToYaw, hash2d } from './types.ts';

export interface LightRequest {
  x: number;
  y: number;
  color: string;
  intensity: number;
  distance: number;
  flicker: number;
  priority?: number;
}

const LIGHT_POOL_SIZE = 10;
const MAX_LIGHT_CANDIDATES = 128;
const MAX_EVENT_LIGHTS = 8;

const PARTICLE_CAPACITY = 600;
const MIRROR_PARTICLE_END = 120; // 0..119 mirror rt.particles
const BURST_PARTICLE_START = 120; // 120..509 event burst pool
const BURST_PARTICLE_END = 510;
const AMBIENT_PARTICLE_START = 510; // 510..599 ambient dust/embers

const DECAL_CAP = 80;
const DUST_RING_CAP = 16;
const MIST_CAP = 22;

const TELEGRAPH_CONE_CAP = 16;
const TELEGRAPH_CIRCLE_CAP = 16;
const TELEGRAPH_LINE_CAP = 12;
const TELEGRAPH_RING_CAP = 10;
const TELEGRAPH_AINSHAR_CAP = 3;

const SLASH_CAP = 14;
const THRUST_CAP = 8;
const SLAM_CAP = 6;
const BITE_CAP = 8;
const PARRY_CAP = 6;

const POOL_KIND_CAP = 16;

const PROJ_CAPS: Record<RtProjectileKind, number> = {
  arrow_regular: 16,
  arrow_poison: 12,
  arrow_paralysis: 12,
  arrow_heavy: 12,
  fireball: 8,
  flame_wave: 18,
  poison_spit: 12,
  arcane_bolt: 12,
};

interface TelegraphPalette {
  core: THREE.Color;
  edge: THREE.Color;
  deep: THREE.Color;
}

const TELEGRAPH_PALETTES: Record<RtTelegraph['color'], TelegraphPalette> = {
  crimson: {
    core: new THREE.Color(1.45, 0.22, 0.28),
    edge: new THREE.Color(2.15, 0.58, 0.62),
    deep: new THREE.Color(0.58, 0.05, 0.11),
  },
  amber: {
    core: new THREE.Color(1.55, 0.72, 0.16),
    edge: new THREE.Color(2.25, 1.48, 0.52),
    deep: new THREE.Color(0.62, 0.22, 0.03),
  },
  poison: {
    core: new THREE.Color(0.32, 1.48, 0.44),
    edge: new THREE.Color(1.18, 2.15, 0.68),
    deep: new THREE.Color(0.06, 0.36, 0.12),
  },
  gold: {
    core: new THREE.Color(1.95, 1.42, 0.38),
    edge: new THREE.Color(2.85, 2.38, 1.25),
    deep: new THREE.Color(0.75, 0.42, 0.04),
  },
};

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  r: number;
  g: number;
  b: number;
  size: number;
  life: number;
  maxLife: number;
  spin: number;
  phase: number;
  ambientMode: number; // 0 = normal, 1 = ember rise, 2 = dust drift
}

interface DustRingSlot {
  active: boolean;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface MistSlot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  scaleX: number;
  scaleZ: number;
  rotY: number;
  rotSpeed: number;
  life: number;
  maxLife: number;
  seed: number;
}

interface EventLightSlot {
  active: boolean;
  x: number;
  y: number;
  color: string;
  intensity: number;
  distance: number;
  flicker: number;
  priority: number;
  life: number;
  maxLife: number;
}

interface LightCandidate {
  x: number;
  y: number;
  height: number;
  colorHex: number;
  intensity: number;
  distance: number;
  flicker: number;
  priority: number;
  score: number;
}

interface BoundLightState {
  light: THREE.PointLight;
  active: boolean;
  targetX: number;
  targetY: number;
  targetHeight: number;
  colorHex: number;
  currentIntensity: number;
  targetIntensity: number;
  distance: number;
  flicker: number;
  phase: number;
}

interface AinsharVisual {
  group: THREE.Group;
  outerMat: THREE.ShaderMaterial;
  coreMat: THREE.ShaderMaterial;
  sigilMat: THREE.ShaderMaterial;
  ringMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  haloMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  sigilMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  innerCore: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

interface SlamVisual {
  group: THREE.Group;
  ringMat: THREE.ShaderMaterial;
  crestMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  crestMat: THREE.ShaderMaterial;
}

interface BiteVisual {
  group: THREE.Group;
  upperJaw: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  lowerJaw: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  upperMat: THREE.ShaderMaterial;
  lowerMat: THREE.ShaderMaterial;
}

interface ParryVisual {
  group: THREE.Group;
  hexOuter: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  hexInner: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  hexRing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  starH: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  starV: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

interface ProjectileVisual {
  group: THREE.Group;
  matPrimary?: THREE.ShaderMaterial | THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  matSecondary?: THREE.ShaderMaterial | THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  spinner?: THREE.Object3D;
  corona?: THREE.Object3D;
}

interface PoolVisual {
  group: THREE.Group;
  surfaceMat: THREE.ShaderMaterial;
  tongues?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
}

// ---------------------------------------------------------------------------
// GLSL Shaders (WebGL1/2 compatible GLSL ES 1.00, toneMapped: false HDR-ready)
// ---------------------------------------------------------------------------

const FLAT_LOCAL_VERT = /* glsl */ `
  varying vec3 vLocal;
  varying vec2 vUv;
  void main() {
    vLocal = position;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TELEGRAPH_CONE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uDeepColor;
  uniform float uProgress;
  uniform float uArcRad;
  uniform float uTime;
  uniform float uAlpha;
  varying vec3 vLocal;

  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    if (r > 1.0) discard;
    float a = r > 0.0005 ? abs(atan(p.y, p.x + 1e-6)) : 0.0;
    float halfArc = max(0.05, uArcRad * 0.5);
    if (a > halfArc) discard;

    float prog = clamp(uProgress, 0.0, 1.0);
    vec3 inkCol = vec3(0.03, 0.025, 0.06);

    float distSide = max(0.0, halfArc - a) * max(r, 0.14);
    float outerInk = smoothstep(0.925, 0.968, r) * (1.0 - smoothstep(0.992, 1.0, r));
    float sideInk = (1.0 - smoothstep(0.0, 0.042, distSide)) * smoothstep(0.04, 0.12, r);
    float inkRim = max(outerInk, sideInk);

    float outerBorder = smoothstep(0.865, 0.915, r) * (1.0 - smoothstep(0.925, 0.955, r));
    float sideBorder = smoothstep(0.024, 0.042, distSide) * (1.0 - smoothstep(0.048, 0.072, distSide)) * smoothstep(0.06, 0.14, r);
    float border = max(outerBorder, sideBorder);

    // Inner fill sweeping radially from apex to radius
    float fillMask = 1.0 - smoothstep(prog - 0.022, prog + 0.014, r);
    float leadEdge = smoothstep(prog - 0.085, prog - 0.008, r) * (1.0 - smoothstep(prog - 0.005, prog + 0.020, r));
    float leadInk = smoothstep(prog - 0.002, prog + 0.014, r) * (1.0 - smoothstep(prog + 0.018, prog + 0.036, r)) * (1.0 - step(0.95, prog));

    // Ornate segmented gothic rune ticks along inner arc
    float runeArcBand = smoothstep(0.74, 0.765, r) * (1.0 - smoothstep(0.815, 0.84, r));
    float runeDash = smoothstep(0.15, 0.30, sin(a * 28.0 + uTime * 0.6)) *
                     step(-0.35, cos(a * 14.0 - 0.5));
    float runeInnerLine = smoothstep(0.51, 0.525, r) * (1.0 - smoothstep(0.535, 0.55, r)) * 0.55;

    // Outward-rushing chevron arrows pointing toward outer arc (r increases as time advances, tip at a=0 leads ahead)
    float chevPhase = fract(r * 3.8 + a * 1.15 - uTime * 2.2);
    float chev = smoothstep(0.22, 0.34, chevPhase) * (1.0 - smoothstep(0.45, 0.58, chevPhase));
    chev *= smoothstep(0.18, 0.32, r) * (1.0 - smoothstep(0.80, 0.88, r)) * (1.0 - smoothstep(halfArc * 0.68, halfArc * 0.92, a));

    float baseFill = 0.16 * (1.0 - smoothstep(0.94, 1.0, r));
    float filledWash = fillMask * (0.34 + 0.18 * smoothstep(0.0, 1.0, r / max(prog, 0.05)));
    float pulse = 0.88 + 0.12 * sin(uTime * 11.0);

    vec3 col = uDeepColor * baseFill;
    col += uColor * (filledWash * (0.85 + 0.25 * prog) + runeArcBand * runeDash * 0.78 + runeInnerLine * 0.6 + chev * 0.82);
    col += uEdgeColor * (border * 1.25 * pulse + leadEdge * 1.65 + chev * 0.28);

    float totalInk = clamp(max(inkRim, leadInk * 0.75), 0.0, 1.0);
    col = mix(col, inkCol, totalInk * 0.92);

    float alpha = clamp((baseFill + filledWash * 0.82 + border * 0.92 + leadEdge * 0.94 + runeArcBand * runeDash * 0.68 + chev * 0.65 + totalInk * 0.94) * uAlpha, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const TELEGRAPH_CIRCLE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uDeepColor;
  uniform float uProgress;
  uniform float uTime;
  uniform float uAlpha;
  varying vec3 vLocal;

  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    if (r > 1.0) discard;
    float a = r > 0.0005 ? atan(p.y, p.x + 1e-6) : 0.0;
    float prog = clamp(uProgress, 0.0, 1.0);
    vec3 inkCol = vec3(0.03, 0.025, 0.06);

    // Bold dark obsidian-ink outer frame + secondary inner ring contour
    float outerInk = smoothstep(0.925, 0.968, r) * (1.0 - smoothstep(0.992, 1.0, r));
    float innerInk = smoothstep(0.84, 0.862, r) * (1.0 - smoothstep(0.872, 0.888, r));
    float outerRim = smoothstep(0.875, 0.915, r) * (1.0 - smoothstep(0.925, 0.955, r));

    // Ornate segmented gothic rune ticks around perimeter
    float runeBand = smoothstep(0.68, 0.705, r) * (1.0 - smoothstep(0.79, 0.815, r));
    float runeSegs = smoothstep(0.25, 0.42, sin(a * 16.0 - uTime * 1.1)) *
                     step(-0.25, cos(a * 8.0 + uTime * 0.45));
    float runeTicks = step(0.84, sin(a * 32.0 - uTime * 1.1)) *
                      smoothstep(0.62, 0.65, r) * (1.0 - smoothstep(0.68, 0.70, r));
    // 4 cardinal diamond sigil pips
    float cardAngle = abs(sin(a * 2.0));
    float cardPip = (1.0 - smoothstep(0.0, 0.14, cardAngle)) *
                    smoothstep(0.56, 0.60, r) * (1.0 - smoothstep(0.66, 0.70, r));

    float midDash = smoothstep(0.50, 0.525, r) * (1.0 - smoothstep(0.535, 0.56, r)) *
                    (0.35 + 0.65 * step(0.0, sin(a * 12.0 + uTime * 2.0)));
    float expandRing = smoothstep(prog - 0.075, prog - 0.008, r) * (1.0 - smoothstep(prog - 0.004, prog + 0.022, r));
    float leadInk = smoothstep(prog + 0.004, prog + 0.020, r) * (1.0 - smoothstep(prog + 0.024, prog + 0.044, r)) * (1.0 - step(0.94, prog));
    float innerDisc = 1.0 - smoothstep(prog - 0.025, prog + 0.018, r);
    float centerCross = (1.0 - smoothstep(0.0, 0.036, abs(p.x))) * (1.0 - smoothstep(0.0, 0.24, abs(p.y))) +
                        (1.0 - smoothstep(0.0, 0.036, abs(p.y))) * (1.0 - smoothstep(0.0, 0.24, abs(p.x)));
    centerCross = clamp(centerCross, 0.0, 1.0) * 0.45;

    float pulse = 0.88 + 0.12 * sin(uTime * 10.5);
    float bg = 0.15 * (1.0 - smoothstep(0.94, 1.0, r));
    vec3 col = uDeepColor * bg;
    col += uColor * (innerDisc * (0.28 + 0.24 * prog) + midDash * 0.6 + runeBand * runeSegs * 0.72 + runeTicks * 0.85 + centerCross * 0.7);
    col += uEdgeColor * (outerRim * 1.25 * pulse + expandRing * 1.7 + cardPip * 1.35);

    float totalInk = clamp(max(max(outerInk, innerInk * 0.68), leadInk * 0.78), 0.0, 1.0);
    col = mix(col, inkCol, totalInk * 0.92);

    float alpha = clamp((bg + innerDisc * 0.54 + outerRim * 0.92 + expandRing * 0.94 + midDash * 0.5 + runeBand * runeSegs * 0.68 + runeTicks * 0.72 + cardPip * 0.88 + centerCross * 0.35 + totalInk * 0.94) * uAlpha, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const TELEGRAPH_LINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uDeepColor;
  uniform float uProgress;
  uniform float uTime;
  uniform float uLength;
  uniform float uWidth;
  uniform float uAlpha;
  varying vec3 vLocal;

  void main() {
    float x = vLocal.x; // 0..1 from source toward target (+X)
    float y = vLocal.z; // -0.5..0.5 across width
    float ay = abs(y);
    float prog = clamp(uProgress, 0.0, 1.0);
    vec3 inkCol = vec3(0.03, 0.025, 0.06);

    // Bold dark obsidian-ink outer frame along corridor rails and caps
    float sideInk = smoothstep(0.435, 0.485, ay);
    float capStartInk = 1.0 - smoothstep(0.0, 0.028, x);
    float capEndInk = smoothstep(0.965, 0.995, x);
    float outerInk = max(sideInk, max(capStartInk, capEndInk));

    float sideBorder = smoothstep(0.365, 0.415, ay) * (1.0 - smoothstep(0.425, 0.455, ay));
    float capStart = smoothstep(0.020, 0.042, x) * (1.0 - smoothstep(0.048, 0.068, x));
    float capEnd = smoothstep(0.915, 0.948, x) * (1.0 - smoothstep(0.955, 0.980, x));
    float border = max(sideBorder, max(capStart, capEnd) * 0.95);

    // Gothic segmented rail ticks along lane edges
    float aspect = max(1.0, uLength / max(0.35, uWidth));
    float railTicks = smoothstep(0.30, 0.34, ay) * (1.0 - smoothstep(0.35, 0.37, ay)) *
                      step(0.35, sin(x * aspect * 10.5 - uTime * 3.0));

    // Scrolling chevron arrows ">" rushing toward +X target (ink-shadowed behind!)
    float chevCoord = x * aspect * 0.92 + ay * 1.38 - uTime * 2.8;
    float chevPhase = fract(chevCoord);
    float chev = smoothstep(0.22, 0.34, chevPhase) * (1.0 - smoothstep(0.46, 0.58, chevPhase));
    float chevInk = smoothstep(0.14, 0.22, chevPhase) * (1.0 - smoothstep(0.23, 0.32, chevPhase));
    float chevMask = 1.0 - smoothstep(0.29, 0.38, ay);
    chev *= chevMask;
    chevInk *= chevMask;

    float fill = 1.0 - smoothstep(prog - 0.035, prog + 0.015, x);
    float surge = smoothstep(prog - 0.11, prog - 0.008, x) * (1.0 - smoothstep(prog - 0.004, prog + 0.028, x));
    float surgeInk = smoothstep(prog + 0.004, prog + 0.020, x) * (1.0 - smoothstep(prog + 0.026, prog + 0.048, x)) * (1.0 - step(0.95, prog));

    float bg = 0.16;
    float pulse = 0.88 + 0.12 * sin(uTime * 12.0);
    vec3 col = uDeepColor * bg;
    col += uColor * (fill * 0.34 + chev * 0.92 + railTicks * 0.65);
    col += uEdgeColor * (border * 1.2 * pulse + surge * 1.65 + chev * 0.42);

    float totalInk = clamp(max(max(outerInk, chevInk * 0.72), surgeInk * 0.78), 0.0, 1.0);
    col = mix(col, inkCol, totalInk * 0.92);

    float alpha = clamp((bg + fill * 0.46 + border * 0.92 + chev * 0.78 + railTicks * 0.62 + surge * 0.92 + totalInk * 0.94) * uAlpha, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const TELEGRAPH_RING_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uDeepColor;
  uniform float uProgress;
  uniform float uInnerFrac;
  uniform float uTime;
  uniform float uAlpha;
  varying vec3 vLocal;

  void main() {
    float r = length(vLocal.xz);
    float innerF = clamp(uInnerFrac, 0.05, 0.94);
    if (r < innerF - 0.02 || r > 1.0) discard;

    float prog = clamp(uProgress, 0.0, 1.0);
    vec3 inkCol = vec3(0.03, 0.025, 0.06);
    float bandT = clamp((r - innerF) / max(0.05, 1.0 - innerF), 0.0, 1.0);

    float innerInk = 1.0 - smoothstep(0.0, 0.055, bandT);
    float outerInk = smoothstep(0.94, 0.992, bandT);
    float rimInk = max(innerInk, outerInk);

    float innerEdge = smoothstep(0.045, 0.095, bandT) * (1.0 - smoothstep(0.11, 0.155, bandT));
    float outerEdge = smoothstep(0.84, 0.895, bandT) * (1.0 - smoothstep(0.91, 0.95, bandT));
    float rim = max(innerEdge, outerEdge);

    float wave = smoothstep(prog - 0.17, prog - 0.015, bandT) * (1.0 - smoothstep(prog - 0.008, prog + 0.05, bandT));
    float fill = 1.0 - smoothstep(prog - 0.035, prog + 0.018, bandT);
    float a = r > 0.0005 ? atan(vLocal.z, vLocal.x + 1e-6) : 0.0;

    // Ornate gothic rune band cycling around the ring mid-band
    float midBand = smoothstep(0.32, 0.38, bandT) * (1.0 - smoothstep(0.62, 0.68, bandT));
    float runes = (smoothstep(0.28, 0.44, sin(a * 18.0 + uTime * 2.2)) * step(-0.2, cos(a * 9.0 - uTime * 0.8))) * midBand;
    float ticks = step(0.82, sin(a * 36.0 - uTime * 1.4)) * smoothstep(0.16, 0.22, bandT) * (1.0 - smoothstep(0.28, 0.32, bandT));

    float mask = smoothstep(innerF - 0.02, innerF + 0.012, r) * (1.0 - smoothstep(0.98, 1.0, r));
    vec3 col = uDeepColor * 0.22 + uColor * (fill * 0.42 + runes * 0.88 + ticks * 0.72) + uEdgeColor * (rim * 1.3 + wave * 1.7);
    col = mix(col, inkCol, rimInk * 0.92);

    float alpha = clamp((0.18 + fill * 0.46 + rim * 0.92 + wave * 0.92 + runes * 0.72 + ticks * 0.6 + rimInk * 0.95) * mask * uAlpha, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const AINSHAR_COLUMN_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const AINSHAR_COLUMN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uAlpha;
  uniform float uIsCore;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  void main() {
    float prog = clamp(uProgress, 0.0, 1.0);
    float fresnel = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float heightFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.76, 1.0, vUv.y));

    if (uIsCore > 0.5) {
      float beam = pow(max(fresnel, 0.0001), 1.45) * (0.65 + 0.55 * prog);
      float pulse = 0.86 + 0.14 * sin(uTime * 22.0 - vUv.y * 12.0);
      vec3 col = vec3(3.1, 2.55, 1.35) * beam * pulse;
      gl_FragColor = vec4(col, clamp(beam * heightFade * uAlpha * 0.95, 0.0, 1.0));
      return;
    }

    float angle = vUv.x * 6.2831853;
    // Spiraling golden runic streaks descending from the sky
    float helix1 = pow(max(0.5 + 0.5 * sin(angle * 6.0 + vUv.y * 18.0 + uTime * 5.2), 0.0001), 6.0);
    float helix2 = pow(max(0.5 + 0.5 * sin(angle * 10.0 - vUv.y * 28.0 + uTime * 7.8), 0.0001), 8.0);
    float runeBand = step(0.84, fract(vUv.y * 7.0 + uTime * 0.85)) *
                     smoothstep(0.2, 0.6, sin(angle * 16.0 - uTime * 3.0) * 0.5 + 0.5);
    float streak = 0.55 + 0.45 * sin(angle * 12.0 + uTime * 2.4);
    float edgeGlow = pow(max(1.0 - fresnel, 0.0001), 1.65) * 0.85 + pow(max(fresnel, 0.0001), 2.2) * 0.55;

    float intensity = (0.28 + 0.72 * prog) * (edgeGlow * streak * 0.65 + helix1 * 1.1 + helix2 * 0.85 + runeBand * 1.35);
    vec3 col = mix(vec3(1.65, 1.12, 0.25), vec3(2.9, 2.45, 1.25), clamp(helix1 + runeBand, 0.0, 1.0)) * intensity;
    float alpha = clamp(intensity * heightFade * uAlpha * 0.72, 0.0, 0.92);
    gl_FragColor = vec4(col, alpha);
  }
`;

const AINSHAR_SIGIL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uAlpha;
  varying vec3 vLocal;

  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    if (r > 1.0) discard;
    float a = r > 0.0005 ? atan(p.y, p.x + 1e-6) : 0.0;
    float prog = clamp(uProgress, 0.0, 1.0);

    float outer = smoothstep(0.89, 0.94, r) * (1.0 - smoothstep(0.975, 1.0, r));
    float inner = smoothstep(0.58, 0.62, r) * (1.0 - smoothstep(0.65, 0.68, r));
    // Counter-rotating hexagram / 6-point sacred star lines
    float star1 = abs(cos(mod(a + uTime * 1.1, 1.0471975) - 0.5235987)) * r;
    float hexLine1 = smoothstep(0.42, 0.445, star1) * (1.0 - smoothstep(0.455, 0.48, star1)) * step(r, 0.92);
    float star2 = abs(cos(mod(a - uTime * 0.85 + 0.5235987, 1.0471975) - 0.5235987)) * r;
    float hexLine2 = smoothstep(0.42, 0.445, star2) * (1.0 - smoothstep(0.455, 0.48, star2)) * step(r, 0.92);

    // Converging charge ring
    float chargeR = mix(0.95, 0.14, prog);
    float charge = smoothstep(chargeR - 0.05, chargeR, r) * (1.0 - smoothstep(chargeR + 0.005, chargeR + 0.055, r));
    float glyphs = step(0.68, sin(a * 18.0 + uTime * 2.5)) * smoothstep(0.70, 0.74, r) * (1.0 - smoothstep(0.84, 0.87, r));

    float glow = (outer * 1.2 + inner * 0.9 + (hexLine1 + hexLine2) * 0.85 + charge * 1.6 + glyphs * 0.95);
    float wash = (1.0 - smoothstep(0.0, 0.95, r)) * (0.14 + 0.22 * prog);
    vec3 col = vec3(2.2, 1.62, 0.42) * wash + vec3(2.85, 2.35, 1.05) * glow;
    float alpha = clamp((wash + glow * 0.9) * uAlpha, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Parametric curved crescent slash ribbon — strictly honors uArcRad from core!
const SLASH_RIBBON_VERT = /* glsl */ `
  attribute float aT;
  attribute float aR;
  uniform float uArcRad;
  uniform float uRadius;
  uniform float uFlip;
  uniform float uComboTilt;
  uniform float uLifeFrac;
  varying float vT;
  varying float vR;

  void main() {
    vT = aT;
    vR = aR;
    float tDir = uFlip > 0.5 ? (1.0 - aT) : aT;
    // Strict core angular span: [-uArcRad/2 .. +uArcRad/2] around local +X
    float angle = mix(-uArcRad * 0.5, uArcRad * 0.5, tDir);
    float taper = pow(max(sin(aT * 3.14159265), 0.0001), 0.65);
    float widthFrac = mix(0.28, 0.52, taper);
    float innerR = uRadius * (1.0 - widthFrac);
    float outerR = uRadius * (1.0 + 0.07 * sin(aT * 3.14159265));
    // Subtle outward expansion as slash dissolves
    float expand = 1.0 + uLifeFrac * 0.08;
    float rad = mix(innerR, outerR, aR) * expand;
    // Slight vertical 3D arc tilt so it reads powerfully from high isometric camera
    float swingSign = uFlip > 0.5 ? -1.0 : 1.0;
    float y = 0.88 + sin((aT - 0.5) * 3.14159265) * 0.22 * uComboTilt * swingSign + (aR - 0.5) * 0.06;

    vec3 displaced = vec3(cos(angle) * rad, y, sin(angle) * rad);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const SLASH_RIBBON_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uLifeFrac;
  varying float vT;
  varying float vR;

  void main() {
    vec3 inkCol = vec3(0.03, 0.025, 0.06);

    // Leading head sweeps along vT from 0 -> 1 cleanly
    float head = clamp(uLifeFrac * 1.48, 0.0, 1.38);
    float trailWindow = smoothstep(head - 0.95, head - 0.14, vT) * (1.0 - smoothstep(head - 0.02, head + 0.08, vT));
    // Preserve bold graphic silhouette in early frames
    float fullFlash = (1.0 - smoothstep(0.0, 0.36, uLifeFrac)) * 0.78;
    float arcEnv = pow(max(sin(vT * 3.14159265), 0.0001), 0.56);

    // Expressive angular gouache brush streaks along the ribbon
    float s1 = 0.5 + 0.5 * sin(vR * 22.0 + sin(vT * 9.0) * 1.6);
    float s2 = 0.5 + 0.5 * sin(vR * 41.0 - vT * 15.0);
    float brush = 0.48 + 0.52 * (0.62 * s1 + 0.38 * s2);

    float fade = 1.0 - smoothstep(0.32, 1.0, uLifeFrac);
    float shapeMask = clamp(max(trailWindow, fullFlash) * arcEnv * fade, 0.0, 1.0);
    // Razor tapered gouache feather along inner trailing tail
    float innerEdgeCut = mix(0.04, 0.24, (1.0 - arcEnv) * 0.5 + (1.0 - brush) * 0.35);
    if (shapeMask < 0.015 || vR < innerEdgeCut * 0.65) discard;

    // Bold comic obsidian-ink contour framing outer arc, inner feather & crescent tips
    float outerInk = smoothstep(0.865, 0.928, vR) * (1.0 - smoothstep(0.975, 1.0, vR));
    float innerInk = (1.0 - smoothstep(innerEdgeCut * 0.65, innerEdgeCut + 0.095, vR)) * 0.78;
    float tipInk = (1.0 - smoothstep(0.08, 0.24, arcEnv)) * 0.85 * smoothstep(0.18, 0.88, vR);
    float inkMask = clamp(max(outerInk, max(innerInk, tipInk)), 0.0, 1.0);

    // Blazing brush-streaked core & fiery/silver leading blade edge (HDR > 1.5 blooms under NormalBlending!)
    float coreBand = smoothstep(0.64, 0.84, vR) * (1.0 - smoothstep(0.865, 0.91, vR));
    float headFlare = smoothstep(head - 0.24, head - 0.02, vT) * (1.0 - smoothstep(head - 0.01, head + 0.07, vT));
    vec3 paintedCol = uColor * (1.15 + 0.78 * brush);
    vec3 blazeCol = mix(paintedCol, uCoreColor * 2.35, clamp(coreBand * 0.92 + headFlare * 0.65 + (1.0 - uLifeFrac) * 0.28, 0.0, 1.0));
    vec3 finalCol = mix(blazeCol, inkCol, inkMask * 0.94);

    float strokeBody = smoothstep(innerEdgeCut * 0.65, innerEdgeCut + 0.14, vR) * (1.0 - smoothstep(0.975, 1.0, vR));
    float alpha = clamp(max(strokeBody * (0.72 + 0.28 * brush), inkMask * 0.96) * shapeMask * 1.15, 0.0, 0.97);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

const THRUST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uLifeFrac;
  varying vec2 vUv;

  void main() {
    float x = vUv.x; // 0 base -> 1 tip
    float y = abs(vUv.y - 0.5) * 2.0; // 0 center -> 1 edge
    float lanceProfile = sin(clamp(x, 0.0, 1.0) * 3.14159265);
    float widthLimit = max(0.08, mix(0.24, 0.92, lanceProfile) * (1.0 - uLifeFrac * 0.58));
    if (y > widthLimit) discard;

    vec3 inkCol = vec3(0.03, 0.025, 0.06);
    float ny = y / widthLimit;
    float streak = smoothstep(uLifeFrac * 0.36, uLifeFrac * 0.36 + 0.22, x);
    float fade = 1.0 - smoothstep(0.28, 1.0, uLifeFrac);
    float brush = 0.58 + 0.42 * sin(ny * 18.0 + x * 10.0 - uLifeFrac * 12.0);

    // Bold obsidian-ink outline around lance silhouette & rear tip
    float edgeInk = smoothstep(0.72, 0.89, ny);
    float core = 1.0 - smoothstep(0.0, 0.40, ny);
    float tipFlash = smoothstep(0.54, 0.95, x) * (1.0 - uLifeFrac * 0.48);

    vec3 energy = mix(uColor * (1.28 + 0.45 * brush), uCoreColor * 2.45, clamp(core * 0.85 + tipFlash * 0.62, 0.0, 1.0));
    vec3 col = mix(energy, inkCol, edgeInk * 0.94);

    float alpha = clamp(max(1.0 - smoothstep(0.88, 1.0, ny), edgeInk * 0.95) * streak * fade, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const SLAM_RING_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uArcRad;
  uniform float uLifeFrac;
  varying vec3 vLocal;

  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    if (r > 1.0) discard;
    float a = r > 0.0005 ? abs(atan(p.y, p.x + 1e-6)) : 0.0;
    if (a > uArcRad * 0.5 && uArcRad < 6.15) discard;

    vec3 inkCol = vec3(0.03, 0.025, 0.06);
    float prog = clamp(uLifeFrac, 0.0, 1.0);
    float front = mix(0.24, 0.90, pow(max(prog, 0.0001), 0.54));

    // Hand-drawn gouache radial streaks & impact cracks
    float brush = 0.5 + 0.5 * sin(a * 22.0 + r * 7.0);
    float cracks = pow(max(0.5 + 0.5 * sin(a * 18.0 + r * 5.0), 0.0001), 5.0) *
                   (1.0 - smoothstep(front - 0.02, front + 0.04, r)) * smoothstep(0.10, max(0.15, front - 0.06), r);

    float bandInner = front - 0.23;
    float band = smoothstep(bandInner, bandInner + 0.06, r) * (1.0 - smoothstep(front - 0.01, front + 0.035, r));
    // Dark obsidian-ink rim hugging both leading outer edge and trailing inner edge of shockwave
    float outerInk = smoothstep(front - 0.002, front + 0.028, r) * (1.0 - smoothstep(front + 0.042, front + 0.082, r));
    float innerInk = smoothstep(bandInner - 0.045, bandInner - 0.008, r) * (1.0 - smoothstep(bandInner + 0.008, bandInner + 0.038, r));
    float inkMask = clamp(max(max(outerInk, innerInk * 0.72), cracks * 0.85), 0.0, 1.0);

    float fade = 1.0 - smoothstep(0.30, 1.0, prog);
    float hotCore = smoothstep(front - 0.11, front - 0.015, r) * (1.0 - smoothstep(front - 0.005, front + 0.018, r));
    vec3 energy = mix(uColor * (1.35 + 0.55 * brush), uCoreColor * 2.45, clamp(hotCore * 0.9 + (1.0 - prog) * 0.30, 0.0, 1.0));
    vec3 col = mix(energy, inkCol, inkMask * 0.92);

    float alpha = clamp(max(band * (0.85 + 0.15 * brush), inkMask * 0.94) * fade, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const SLAM_CREST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uLifeFrac;
  varying vec2 vUv;

  void main() {
    vec3 inkCol = vec3(0.03, 0.025, 0.06);
    // Triangle spike UVs: (0,0), (1,0), (0.5,1) -> compute distance from sloped edges
    float distEdge = min(vUv.x - 0.5 * vUv.y, (1.0 - 0.5 * vUv.y) - vUv.x);
    float edgeInk = 1.0 - smoothstep(0.035, 0.11, max(0.0, distEdge));
    float fade = 1.0 - smoothstep(0.20, 1.0, uLifeFrac);
    float baseGlow = 1.0 - smoothstep(0.0, 0.82, vUv.y);
    vec3 energy = mix(uColor * 1.48, uCoreColor * 2.45, baseGlow * 0.84);
    vec3 col = mix(energy, inkCol, edgeInk * 0.94);
    gl_FragColor = vec4(col, clamp(fade * max(0.55 + 0.45 * baseGlow, edgeInk * 0.95), 0.0, 0.96));
  }
`;

const BITE_JAW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uLifeFrac;
  varying vec2 vUv;

  void main() {
    vec3 inkCol = vec3(0.03, 0.025, 0.06);
    // Arc of menacing curved comic-inked teeth along U, root-to-tip along V
    float arch = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
    float toothFreq = fract(vUv.x * 5.0);
    float toothTip = 1.0 - abs(toothFreq * 2.0 - 1.0);
    float toothHeight = mix(0.24, 1.0, pow(max(toothTip, 0.0001), 0.65)) * arch;
    if (vUv.y > toothHeight) discard;

    float dTip = toothHeight - vUv.y;
    // Crisp dark ink border framing each individual fang silhouette + gum line
    float fangInk = (1.0 - smoothstep(0.025, 0.095, dTip)) + (1.0 - smoothstep(0.0, 0.08, vUv.y)) * 0.72;
    fangInk = clamp(fangInk, 0.0, 1.0);

    float core = smoothstep(0.18, 0.84, vUv.y / max(toothHeight, 0.05));
    float fade = 1.0 - smoothstep(0.42, 1.0, uLifeFrac);
    vec3 energy = mix(uColor * 1.25, uCoreColor * 2.30, clamp(core * 0.88 + 0.20, 0.0, 1.0));
    vec3 col = mix(energy, inkCol, fangInk * 0.95);
    gl_FragColor = vec4(col, clamp(fade * max(0.76 + 0.22 * core, fangInk * 0.97), 0.0, 0.98));
  }
`;

const FIREBALL_CORONA_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vPos;
  void main() {
    vPos = position;
    float wobble = 0.09 * sin(position.x * 11.0 + uTime * 18.0) *
                   cos(position.y * 9.0 - uTime * 14.0) +
                   0.06 * sin(position.z * 13.0 + uTime * 21.0);
    vec3 p = position * (1.0 + wobble);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FIREBALL_CORONA_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vPos;
  void main() {
    float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float swirl = 0.5 + 0.5 * sin(vPos.x * 14.0 + vPos.y * 10.0 - uTime * 16.0);
    float rim = pow(max(1.0 - ndv, 0.0001), 1.4);
    float heat = clamp(rim * 0.85 + swirl * 0.45, 0.0, 1.0);
    vec3 col = mix(vec3(2.2, 0.55, 0.06), vec3(2.9, 1.95, 0.55), heat);
    gl_FragColor = vec4(col, clamp(0.42 + rim * 0.55, 0.0, 0.92));
  }
`;

const FLAME_WAVE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uLifeFrac;
  varying vec2 vUv;
  void main() {
    float x = vUv.x;
    float y = vUv.y;
    float arch = sin(x * 3.14159265);
    float tongue = 0.5 + 0.5 * sin(x * 22.0 + uTime * 14.0) * 0.65 + 0.35 * sin(x * 35.0 - uTime * 19.0);
    float maxH = arch * (0.58 + 0.42 * tongue);
    if (y > maxH) discard;

    float t = y / max(0.05, maxH);
    float core = 1.0 - smoothstep(0.0, 0.55, t);
    float fade = (1.0 - smoothstep(0.55, 1.0, uLifeFrac)) * smoothstep(0.0, 0.12, arch);
    vec3 col = mix(vec3(1.85, 0.45, 0.06), vec3(2.75, 2.05, 0.65), core * 0.82);
    float alpha = clamp((1.0 - smoothstep(0.65, 1.0, t)) * fade * 0.92, 0.0, 0.95);
    gl_FragColor = vec4(col, alpha);
  }
`;

const POISON_SPIT_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vBubble;
  void main() {
    float b = 0.5 + 0.5 * sin(position.x * 16.0 + uTime * 11.0) * cos(position.z * 14.0 - uTime * 9.0);
    float disp = 0.12 * b;
    vBubble = b;
    vec3 p = position * (1.0 + disp);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const POISON_SPIT_FRAG = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vBubble;
  void main() {
    float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float rim = pow(max(1.0 - ndv, 0.0001), 1.85);
    vec3 col = mix(vec3(0.18, 0.85, 0.16), vec3(1.05, 2.05, 0.48), clamp(rim * 0.85 + vBubble * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(0.68 + rim * 0.28, 0.0, 0.94));
  }
`;

const ARCANE_CORE_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float pulse = 0.82 + 0.18 * sin(uTime * 16.0 + vUv.y * 8.0);
    vec3 col = mix(vec3(0.72, 0.45, 2.25), vec3(0.85, 2.15, 2.55), 0.5 + 0.5 * sin(vUv.x * 6.283 + uTime * 6.0));
    gl_FragColor = vec4(col * pulse, 0.96);
  }
`;

const POOL_POISON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uAlpha;
  varying vec3 vLocal;
  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    float a = r > 0.0005 ? atan(p.y, p.x + 1e-6) : 0.0;
    float edgeR = 0.84 + 0.09 * sin(a * 5.0 + uSeed) + 0.05 * cos(a * 9.0 - uSeed * 1.7 + uTime * 0.4);
    if (r > edgeR) discard;

    float nr = r / max(edgeR, 0.1);
    float rim = smoothstep(0.76, 0.96, nr);
    float ripple1 = sin(length(p * 4.8 + vec2(sin(uTime * 0.8 + uSeed), cos(uTime * 0.6))) * 3.8 - uTime * 4.2);
    float ripple2 = sin(length(p * 6.2 - vec2(0.35 * sin(uSeed), 0.45 * cos(uTime * 0.9))) * 4.4 - uTime * 5.0);
    float bub = smoothstep(0.76, 0.95, 0.5 + 0.5 * (ripple1 * 0.55 + ripple2 * 0.45));
    float body = 0.5 + 0.5 * sin(p.x * 5.5 + uTime * 1.3) * cos(p.y * 5.2 - uTime * 1.1);

    vec3 darkAcid = vec3(0.06, 0.34, 0.09);
    vec3 midAcid = vec3(0.24, 1.05, 0.24);
    vec3 glowAcid = vec3(0.95, 1.95, 0.48);

    vec3 col = mix(darkAcid, midAcid, body * 0.8);
    col = mix(col, glowAcid, clamp(bub * 0.72 + rim * 0.82, 0.0, 1.0));
    float alpha = (1.0 - smoothstep(0.88, 1.0, nr)) * uAlpha * 0.86;
    gl_FragColor = vec4(col, alpha);
  }
`;

const POOL_FIRE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uAlpha;
  varying vec3 vLocal;
  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    float a = r > 0.0005 ? atan(p.y, p.x + 1e-6) : 0.0;
    float edgeR = 0.84 + 0.08 * sin(a * 6.0 + uSeed * 2.1 + uTime * 1.9) + 0.05 * cos(a * 11.0 - uTime * 3.1);
    if (r > edgeR) discard;

    float nr = r / max(edgeR, 0.1);
    float flicker = 0.5 + 0.5 * sin(p.x * 7.2 + uTime * 8.0 + uSeed) * cos(p.y * 6.8 - uTime * 7.2);
    float embers = pow(max(0.5 + 0.5 * sin(p.x * 13.0 - uTime * 6.0) * sin(p.y * 12.0 + uTime * 5.3), 0.0001), 3.0);
    float core = 1.0 - smoothstep(0.0, 0.82, nr);

    vec3 charBase = vec3(0.22, 0.04, 0.02);
    vec3 flameMid = vec3(1.85, 0.52, 0.06);
    vec3 flameHot = vec3(2.55, 1.85, 0.45);

    vec3 col = mix(charBase, flameMid, clamp(core * 0.72 + flicker * 0.45, 0.0, 1.0));
    col = mix(col, flameHot, clamp(core * flicker * 0.72 + embers * 0.65, 0.0, 1.0));
    float alpha = (1.0 - smoothstep(0.84, 1.0, nr)) * uAlpha * 0.88;
    gl_FragColor = vec4(col, alpha);
  }
`;

const POOL_OIL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uAlpha;
  varying vec3 vLocal;
  void main() {
    vec2 p = vLocal.xz;
    float r = length(p);
    float a = r > 0.0005 ? atan(p.y, p.x + 1e-6) : 0.0;
    float edgeR = 0.85 + 0.09 * sin(a * 4.0 + uSeed) + 0.04 * cos(a * 7.0 - uSeed * 1.4);
    if (r > edgeR) discard;

    float nr = r / max(edgeR, 0.1);
    float sheenPhase = p.x * 4.2 + p.y * 3.1 + sin(uTime * 0.75 + uSeed) * 1.4 + nr * 2.5;
    vec3 irid = vec3(
      0.10 + 0.09 * sin(sheenPhase),
      0.11 + 0.08 * sin(sheenPhase + 2.094),
      0.16 + 0.12 * sin(sheenPhase + 4.188)
    );
    float spec = pow(max(0.5 + 0.5 * sin(p.x * 5.0 - p.y * 4.0 + uTime * 1.2), 0.0001), 6.0);
    vec3 col = mix(vec3(0.025, 0.024, 0.032), irid, 0.65 * (1.0 - smoothstep(0.65, 1.0, nr))) + vec3(0.18, 0.22, 0.28) * spec * 0.6;
    float alpha = (1.0 - smoothstep(0.86, 1.0, nr)) * uAlpha * 0.90;
    gl_FragColor = vec4(col, alpha);
  }
`;

const POOL_TONGUE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uAlpha;
  varying vec2 vUv;
  void main() {
    float x = abs(vUv.x - 0.5) * 2.0;
    float y = vUv.y;
    float sway = sin(y * 8.0 - uTime * 13.0 + uSeed) * 0.22 * y;
    float w = max(0.04, (1.0 - y) * 0.85);
    if (abs(vUv.x - 0.5 + sway) * 2.0 > w) discard;

    float core = 1.0 - smoothstep(0.0, 0.65, x + y * 0.6);
    vec3 col = mix(vec3(1.9, 0.48, 0.05), vec3(2.65, 1.95, 0.55), core);
    float alpha = (1.0 - smoothstep(0.68, 1.0, y)) * uAlpha * 0.82;
    gl_FragColor = vec4(col, alpha);
  }
`;

const DUST_RING_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLifeFrac;
  varying vec3 vLocal;
  void main() {
    float r = length(vLocal.xz);
    float band = smoothstep(0.62, 0.78, r) * (1.0 - smoothstep(0.86, 1.0, r));
    float fade = (1.0 - smoothstep(0.15, 1.0, uLifeFrac));
    gl_FragColor = vec4(uColor, clamp(band * fade * 0.68, 0.0, 0.8));
  }
`;

// Soft drifting low-lying atmospheric ground mist wisps (single InstancedMesh draw call)
const MIST_VERT = /* glsl */ `
  attribute vec2 aMistParams; // x = fadeAlpha (0..1), y = seed
  varying vec2 vUv;
  varying vec2 vMist;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    vMist = aMistParams;
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(0.55, 0.60, 0.70);
    #endif
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec2 vMist;
  varying vec3 vColor;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r >= 1.0) discard;
    float radialFade = pow(max(1.0 - r * r, 0.0), 1.85);
    float s = vMist.y;
    float n1 = 0.5 + 0.5 * sin(p.x * 3.1 + uTime * 0.28 + s) * cos(p.y * 2.7 - uTime * 0.22 + s * 1.4);
    float n2 = 0.5 + 0.5 * sin((p.x * 2.2 - p.y * 3.4) * 1.9 - uTime * 0.19 + s * 0.7);
    float cloud = smoothstep(0.24, 0.86, n1 * 0.58 + n2 * 0.42);
    float alpha = radialFade * cloud * vMist.x * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

// ---------------------------------------------------------------------------
// Canvas Texture Generators (organic non-blooming decals)
// ---------------------------------------------------------------------------

function createBloodDecalTexture(seed: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Main organic pooled splat
  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 40);
  grad.addColorStop(0, 'rgba(72, 7, 11, 0.92)');
  grad.addColorStop(0.55, 'rgba(104, 12, 16, 0.86)');
  grad.addColorStop(0.85, 'rgba(58, 6, 9, 0.42)');
  grad.addColorStop(1, 'rgba(40, 4, 6, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const wobble = 0.68 + 0.38 * hash2d(i, seed, 11) + 0.16 * Math.sin(a * 4 + seed);
    const rr = 34 * wobble;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Scattered arterial droplets around main pool
  for (let i = 0; i < 14; i++) {
    const a = hash2d(i, seed, 37) * Math.PI * 2;
    const d = 24 + hash2d(i, seed, 53) * 34;
    const r = 2 + hash2d(i, seed, 71) * 6.5;
    ctx.fillStyle = `rgba(${78 + Math.floor(hash2d(i, seed, 89) * 34)}, 8, 12, ${0.58 + hash2d(i, seed, 101) * 0.34})`;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.25, r * 0.78, a, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createScorchDecalTexture(seed: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 58);
  grad.addColorStop(0, 'rgba(10, 8, 8, 0.94)');
  grad.addColorStop(0.45, 'rgba(20, 16, 14, 0.80)');
  grad.addColorStop(0.75, 'rgba(34, 28, 22, 0.42)');
  grad.addColorStop(1, 'rgba(20, 16, 14, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.fill();

  // Radial blast soot streaks
  ctx.lineCap = 'round';
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + (hash2d(i, seed, 17) - 0.5) * 0.25;
    const len = 34 + hash2d(i, seed, 29) * 26;
    ctx.strokeStyle = `rgba(14, 11, 10, ${0.32 + hash2d(i, seed, 41) * 0.36})`;
    ctx.lineWidth = 2 + hash2d(i, seed, 61) * 5.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  }

  // Cooled ash speckles around outer ring
  for (let i = 0; i < 18; i++) {
    const a = hash2d(i, seed, 83) * Math.PI * 2;
    const d = 22 + hash2d(i, seed, 97) * 28;
    ctx.fillStyle = 'rgba(72, 62, 54, 0.26)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.5 + hash2d(i, seed, 113) * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Custom Parametric Geometries
// ---------------------------------------------------------------------------

function createSlashRibbonGeometry(segments = 48): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const vertCount = (segments + 1) * 2;
  const positions = new Float32Array(vertCount * 3); // dummy bounding volume filled in shader
  const aT = new Float32Array(vertCount);
  const aR = new Float32Array(vertCount);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const v0 = i * 2;
    const v1 = v0 + 1;
    aT[v0] = t;
    aR[v0] = 0;
    aT[v1] = t;
    aR[v1] = 1;
    // Reasonable bounding box positions
    positions[v0 * 3] = Math.cos((t - 0.5) * Math.PI) * 2;
    positions[v0 * 3 + 1] = 0.9;
    positions[v0 * 3 + 2] = Math.sin((t - 0.5) * Math.PI) * 2;
    positions[v1 * 3] = Math.cos((t - 0.5) * Math.PI) * 3;
    positions[v1 * 3 + 1] = 0.9;
    positions[v1 * 3 + 2] = Math.sin((t - 0.5) * Math.PI) * 3;

    if (i < segments) {
      indices.push(v0, v1, v0 + 2);
      indices.push(v1, v1 + 2, v0 + 2);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  geo.setAttribute('aR', new THREE.BufferAttribute(aR, 1));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 6.0);
  return geo;
}

function createSlamCrestGeometry(spikes = 16): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vIdx = 0;

  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2;
    const h = 0.65 + (i % 2 === 0 ? 0.58 : 0.22);
    const spread = 0.14;
    const r = 0.92;
    const ax0 = Math.cos(a - spread) * r;
    const az0 = Math.sin(a - spread) * r;
    const ax1 = Math.cos(a + spread) * r;
    const az1 = Math.sin(a + spread) * r;
    const tipX = Math.cos(a) * (r + 0.22);
    const tipZ = Math.sin(a) * (r + 0.22);

    positions.push(ax0, 0.02, az0, ax1, 0.02, az1, tipX, h, tipZ);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    indices.push(vIdx, vIdx + 1, vIdx + 2);
    vIdx += 3;
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createBiteJawGeometry(): THREE.BufferGeometry {
  const segs = 20;
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const z = (u - 0.5) * 1.15;
    const curveX = Math.cos((u - 0.5) * Math.PI) * 0.42;
    // Root edge (v = 0) and tooth edge (v = 1)
    positions.push(curveX, 0.0, z);
    uvs.push(u, 0);
    positions.push(curveX, 0.42, z);
    uvs.push(u, 1);
    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createFlameWaveGeometry(): THREE.BufferGeometry {
  const segs = 16;
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const z = (u - 0.5) * 1.15;
    const curveX = Math.cos((u - 0.5) * Math.PI) * 0.28;
    positions.push(curveX, 0.0, z);
    uvs.push(u, 0);
    positions.push(curveX - 0.14, 1.05, z);
    uvs.push(u, 1);
    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createHexOutlineGeometry(innerR: number, outerR: number): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerR, outerR, 6);
  // Orient normal along local +X so it faces straight out along aimAngle
  geo.rotateY(Math.PI / 2);
  return geo;
}

function parseColorRgb(hex: string, out: THREE.Color): void {
  out.set(hex || '#ffffff');
}

// ---------------------------------------------------------------------------
// Main Vfx3D Class
// ---------------------------------------------------------------------------

export class Vfx3D {
  readonly group = new THREE.Group();
  private readonly _textures: PBRTextureBank;

  private elapsed = 0;
  private prevPlayerDashTimer = 0;
  private ambientSeedInit = false;

  // Sub-groups for clean hierarchy
  private readonly decalsGroup = new THREE.Group();
  private readonly poolsGroup = new THREE.Group();
  private readonly telegraphsGroup = new THREE.Group();
  private readonly slashesGroup = new THREE.Group();
  private readonly projectilesGroup = new THREE.Group();
  private readonly dustRingsGroup = new THREE.Group();
  private readonly lightsGroup = new THREE.Group();

  // Shared geometries & textures owned by Vfx3D (disposed cleanly in dispose())
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly flatDiscGeo: THREE.BufferGeometry;
  private readonly flatLineGeo: THREE.BufferGeometry;
  private readonly flatUnitGeo: THREE.BufferGeometry;
  private readonly slashRibbonGeo: THREE.BufferGeometry;
  private readonly thrustRibbonGeo: THREE.BufferGeometry;
  private readonly slamCrestGeo: THREE.BufferGeometry;
  private readonly biteJawGeo: THREE.BufferGeometry;
  private readonly flameWaveGeo: THREE.BufferGeometry;
  private readonly tongueGeo: THREE.BufferGeometry;

  // Telegraph pools
  private readonly conePool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly circlePool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly linePool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly ringPool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly ainsharPool: AinsharVisual[] = [];

  // Slash arc pools
  private readonly slashPool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly thrustPool: THREE.Group[] = [];
  private readonly thrustMats: THREE.ShaderMaterial[] = [];
  private readonly slamPool: SlamVisual[] = [];
  private readonly bitePool: BiteVisual[] = [];
  private readonly parryPool: ParryVisual[] = [];
  private readonly seenSlamArcIds: string[] = new Array(32).fill('');
  private seenSlamCursor = 0;

  // Projectile pools
  private readonly projPools: Record<RtProjectileKind, ProjectileVisual[]>;

  // Hazard pools
  private readonly hazardPools: Record<RtHazardPool['kind'], PoolVisual[]>;

  // Persistent decals (ring buffer cap 80)
  private readonly decalMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly bloodDecalMats: THREE.MeshBasicMaterial[] = [];
  private readonly scorchDecalMats: THREE.MeshBasicMaterial[] = [];
  private decalCursor = 0;

  // Expanding dust rings
  private readonly dustRings: DustRingSlot[] = [];
  private dustRingCursor = 0;

  // InstancedMesh particle system (capacity 600, single draw call!)
  private readonly particleMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly particles: ParticleSlot[] = [];
  private burstCursor = BURST_PARTICLE_START;

  // Drifting low-lying atmospheric ground mist wisps (22, single draw call!)
  private readonly mistMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly mistParamsData: Float32Array;
  private readonly mistParamsAttr: THREE.InstancedBufferAttribute;
  private readonly mistSlots: MistSlot[] = [];
  private mistSeedInit = false;

  // Dynamic PointLight pool (10 lights)
  private readonly boundLights: BoundLightState[] = [];
  private readonly lightCandidates: LightCandidate[] = [];
  private readonly eventLights: EventLightSlot[] = [];
  private eventLightCursor = 0;

  // Reusable per-frame scratch math objects (zero allocations!)
  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();
  private readonly _qA = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _mat4 = new THREE.Matrix4();
  private readonly _color = new THREE.Color();
  private readonly _colorCore = new THREE.Color();
  private readonly _selectedIdx: number[] = new Array(LIGHT_POOL_SIZE).fill(-1);
  private readonly _usedCandidate: boolean[] = new Array(MAX_LIGHT_CANDIDATES).fill(false);
  private readonly _slotAssigned: boolean[] = new Array(LIGHT_POOL_SIZE).fill(false);
  private readonly _candClaimed: boolean[] = new Array(LIGHT_POOL_SIZE).fill(false);

  constructor(textures: PBRTextureBank) {
    this._textures = textures;
    void this._textures;

    this.group.name = 'vfx3d';
    this.group.add(
      this.decalsGroup,
      this.poolsGroup,
      this.telegraphsGroup,
      this.dustRingsGroup,
      this.slashesGroup,
      this.projectilesGroup,
      this.lightsGroup
    );

    // Build shared geometries once
    this.flatUnitGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    this.flatUnitGeo.rotateX(-Math.PI / 2);

    this.flatDiscGeo = this.trackGeo(new THREE.PlaneGeometry(2, 2));
    this.flatDiscGeo.rotateX(-Math.PI / 2);

    this.flatLineGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    this.flatLineGeo.rotateX(-Math.PI / 2);
    this.flatLineGeo.translate(0.5, 0, 0);

    this.slashRibbonGeo = this.trackGeo(createSlashRibbonGeometry(48));

    this.thrustRibbonGeo = this.trackGeo(new THREE.PlaneGeometry(1, 0.56));
    this.thrustRibbonGeo.rotateX(-Math.PI / 2);
    this.thrustRibbonGeo.translate(0.5, 0, 0);

    this.slamCrestGeo = this.trackGeo(createSlamCrestGeometry(16));
    this.biteJawGeo = this.trackGeo(createBiteJawGeometry());
    this.flameWaveGeo = this.trackGeo(createFlameWaveGeometry());

    this.tongueGeo = this.trackGeo(new THREE.PlaneGeometry(0.46, 0.92));
    this.tongueGeo.translate(0, 0.42, 0);

    // 1. Telegraph pools
    this.initTelegraphPools();

    // 2. Slash / attack ribbon pools
    this.initSlashPools();

    // 3. Projectiles (all 8 RtProjectileKinds)
    this.projPools = this.initProjectilePools();

    // 4. Hazard pools (poison, fire, oil)
    this.hazardPools = this.initHazardPools();

    // 5. Persistent decals (80 ring buffer)
    this.initDecals();

    // 6. InstancedMesh particles (600, single draw call)
    this.particleMesh = this.initParticles();
    this.group.add(this.particleMesh);

    // 6b. Dust rings pool
    this.initDustRings();

    // 6c. Atmospheric ground mist wisps (22, single draw call)
    this.mistParamsData = new Float32Array(MIST_CAP * 2);
    this.mistParamsAttr = new THREE.InstancedBufferAttribute(this.mistParamsData, 2);
    this.mistParamsAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistMesh = this.initMist();
    this.group.add(this.mistMesh);

    // 7. Dynamic PointLight pool (strictly 10!)
    this.initLightPool();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.ownedMats.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.ownedTextures.push(t);
    return t;
  }

  // -------------------------------------------------------------------------
  // Pool Initialization
  // -------------------------------------------------------------------------

  private initTelegraphPools(): void {
    const mkTgMat = (frag: string, extraUniforms: Record<string, THREE.IUniform> = {}) =>
      this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: frag,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
          uniforms: {
            uColor: { value: new THREE.Color(1, 0.2, 0.2) },
            uEdgeColor: { value: new THREE.Color(2, 0.6, 0.6) },
            uDeepColor: { value: new THREE.Color(0.5, 0.05, 0.08) },
            uProgress: { value: 0 },
            uTime: { value: 0 },
            uAlpha: { value: 1 },
            ...extraUniforms,
          },
        })
      );

    for (let i = 0; i < TELEGRAPH_CONE_CAP; i++) {
      const m = new THREE.Mesh(
        this.flatDiscGeo,
        mkTgMat(TELEGRAPH_CONE_FRAG, { uArcRad: { value: 1.0 } })
      );
      m.visible = false;
      m.renderOrder = 12;
      this.telegraphsGroup.add(m);
      this.conePool.push(m);
    }

    for (let i = 0; i < TELEGRAPH_CIRCLE_CAP; i++) {
      const m = new THREE.Mesh(this.flatDiscGeo, mkTgMat(TELEGRAPH_CIRCLE_FRAG));
      m.visible = false;
      m.renderOrder = 12;
      this.telegraphsGroup.add(m);
      this.circlePool.push(m);
    }

    for (let i = 0; i < TELEGRAPH_LINE_CAP; i++) {
      const m = new THREE.Mesh(
        this.flatLineGeo,
        mkTgMat(TELEGRAPH_LINE_FRAG, {
          uLength: { value: 4.0 },
          uWidth: { value: 1.0 },
        })
      );
      m.visible = false;
      m.renderOrder = 12;
      this.telegraphsGroup.add(m);
      this.linePool.push(m);
    }

    for (let i = 0; i < TELEGRAPH_RING_CAP; i++) {
      const m = new THREE.Mesh(
        this.flatDiscGeo,
        mkTgMat(TELEGRAPH_RING_FRAG, { uInnerFrac: { value: 0.45 } })
      );
      m.visible = false;
      m.renderOrder = 12;
      this.telegraphsGroup.add(m);
      this.ringPool.push(m);
    }

    const outerColGeo = this.trackGeo(new THREE.CylinderGeometry(1.0, 1.18, 14.0, 32, 1, true));
    outerColGeo.translate(0, 7.0, 0);
    const coreColGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.36, 14.2, 20, 1, true));
    coreColGeo.translate(0, 7.1, 0);
    const energyRingGeo = this.trackGeo(new THREE.TorusGeometry(1.05, 0.055, 8, 36));
    energyRingGeo.rotateX(Math.PI / 2);
    const haloGeo = this.trackGeo(new THREE.TorusGeometry(1.22, 0.11, 8, 36));
    haloGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < TELEGRAPH_AINSHAR_CAP; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';

      const outerMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: AINSHAR_COLUMN_VERT,
          fragmentShader: AINSHAR_COLUMN_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 0 },
            uAlpha: { value: 1 },
            uIsCore: { value: 0 },
          },
        })
      );
      const outerMesh = new THREE.Mesh(outerColGeo, outerMat);
      outerMesh.renderOrder = 18;

      const coreMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: AINSHAR_COLUMN_VERT,
          fragmentShader: AINSHAR_COLUMN_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 0 },
            uAlpha: { value: 1 },
            uIsCore: { value: 1 },
          },
        })
      );
      const innerCore = new THREE.Mesh(coreColGeo, coreMat);
      innerCore.renderOrder = 19;

      const sigilMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: AINSHAR_SIGIL_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 0 },
            uAlpha: { value: 1 },
          },
        })
      );
      const sigilMesh = new THREE.Mesh(this.flatDiscGeo, sigilMat);
      sigilMesh.position.y = 0.078;
      sigilMesh.renderOrder = 14;

      const ringMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(2.6, 2.05, 0.72),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      const ringMesh = new THREE.Mesh(energyRingGeo, ringMat);
      ringMesh.renderOrder = 18;

      const haloMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(2.2, 1.7, 0.55),
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.y = 13.4;
      haloMesh.renderOrder = 18;

      g.add(outerMesh, innerCore, sigilMesh, ringMesh, haloMesh);
      this.telegraphsGroup.add(g);
      this.ainsharPool.push({
        group: g,
        outerMat,
        coreMat,
        sigilMat,
        ringMesh,
        haloMesh,
        sigilMesh,
        innerCore,
      });
    }
  }

  private initSlashPools(): void {
    // Crescent slashes (strictly driven by uArcRad in vertex shader!)
    for (let i = 0; i < SLASH_CAP; i++) {
      const mat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: SLASH_RIBBON_VERT,
          fragmentShader: SLASH_RIBBON_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          toneMapped: false,
          uniforms: {
            uArcRad: { value: 1.5 },
            uRadius: { value: 1.8 },
            uFlip: { value: 0 },
            uComboTilt: { value: 1 },
            uLifeFrac: { value: 0 },
            uColor: { value: new THREE.Color(1, 1, 1) },
            uCoreColor: { value: new THREE.Color(1, 1, 1) },
          },
        })
      );
      const mesh = new THREE.Mesh(this.slashRibbonGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 22;
      this.slashesGroup.add(mesh);
      this.slashPool.push(mesh);
    }

    // Tapered lance thrusts (two crossed planes for 3D volume)
    for (let i = 0; i < THRUST_CAP; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';
      const mat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: THRUST_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          toneMapped: false,
          uniforms: {
            uColor: { value: new THREE.Color(1, 1, 1) },
            uCoreColor: { value: new THREE.Color(1, 1, 1) },
            uLifeFrac: { value: 0 },
          },
        })
      );
      const hPlane = new THREE.Mesh(this.thrustRibbonGeo, mat);
      const vPlane = new THREE.Mesh(this.thrustRibbonGeo, mat);
      vPlane.rotation.x = Math.PI / 2;
      hPlane.renderOrder = 22;
      vPlane.renderOrder = 22;
      g.add(hPlane, vPlane);
      this.slashesGroup.add(g);
      this.thrustPool.push(g);
      this.thrustMats.push(mat);
    }

    // Slam shockwave + jagged vertical crest
    for (let i = 0; i < SLAM_CAP; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';

      const ringMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: SLAM_RING_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          toneMapped: false,
          uniforms: {
            uColor: { value: new THREE.Color(1, 0.72, 0.25) },
            uCoreColor: { value: new THREE.Color(1, 0.96, 0.82) },
            uArcRad: { value: Math.PI * 2 },
            uLifeFrac: { value: 0 },
          },
        })
      );
      const ringMesh = new THREE.Mesh(this.flatDiscGeo, ringMat);
      ringMesh.position.y = 0.085;
      ringMesh.renderOrder = 21;

      const crestMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: SLAM_CREST_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          toneMapped: false,
          uniforms: {
            uColor: { value: new THREE.Color(1, 0.72, 0.25) },
            uCoreColor: { value: new THREE.Color(1, 0.96, 0.82) },
            uLifeFrac: { value: 0 },
          },
        })
      );
      const crestMesh = new THREE.Mesh(this.slamCrestGeo, crestMat);
      crestMesh.renderOrder = 22;

      g.add(ringMesh, crestMesh);
      this.slashesGroup.add(g);
      this.slamPool.push({ group: g, ringMat, crestMesh, crestMat });
    }

    // Bite upper & lower curved fang jaws snapping shut
    for (let i = 0; i < BITE_CAP; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';

      const mkJawMat = () =>
        this.trackMat(
          new THREE.ShaderMaterial({
            vertexShader: FLAT_LOCAL_VERT,
            fragmentShader: BITE_JAW_FRAG,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
            uniforms: {
              uColor: { value: new THREE.Color(1, 0.35, 0.4) },
              uCoreColor: { value: new THREE.Color(1, 1, 1) },
              uLifeFrac: { value: 0 },
            },
          })
        );

      const upperMat = mkJawMat();
      const lowerMat = mkJawMat();
      const upperJaw = new THREE.Mesh(this.biteJawGeo, upperMat);
      upperJaw.scale.y = -1; // hang upper fangs downward toward center
      const lowerJaw = new THREE.Mesh(this.biteJawGeo, lowerMat); // lower fangs point upward toward center
      upperJaw.renderOrder = 23;
      lowerJaw.renderOrder = 23;

      g.add(upperJaw, lowerJaw);
      this.slashesGroup.add(g);
      this.bitePool.push({ group: g, upperJaw, lowerJaw, upperMat, lowerMat });
    }

    // Parry HDR golden hexagon shield flare
    const hexOuterGeo = this.trackGeo(createHexOutlineGeometry(0.68, 0.86));
    const hexInnerGeo = this.trackGeo(createHexOutlineGeometry(0.32, 0.42));
    const hexRingGeo = this.trackGeo(createHexOutlineGeometry(0.88, 0.98));
    const starGeo = this.trackGeo(new THREE.PlaneGeometry(0.09, 2.2));
    starGeo.rotateY(Math.PI / 2);

    for (let i = 0; i < PARRY_CAP; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';

      const mkParryMat = (r: number, gr: number, b: number) =>
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(r, gr, b),
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
          })
        );

      const hexOuter = new THREE.Mesh(hexOuterGeo, mkParryMat(2.9, 2.15, 0.55));
      const hexInner = new THREE.Mesh(hexInnerGeo, mkParryMat(3.4, 3.0, 1.8));
      const hexRing = new THREE.Mesh(hexRingGeo, mkParryMat(2.5, 1.85, 0.45));
      const starH = new THREE.Mesh(starGeo, mkParryMat(3.6, 3.2, 1.9));
      const starV = new THREE.Mesh(starGeo, mkParryMat(3.6, 3.2, 1.9));
      starV.rotation.x = Math.PI / 2;

      hexOuter.renderOrder = 25;
      hexInner.renderOrder = 26;
      hexRing.renderOrder = 24;
      starH.renderOrder = 26;
      starV.renderOrder = 26;

      g.add(hexOuter, hexInner, hexRing, starH, starV);
      this.slashesGroup.add(g);
      this.parryPool.push({ group: g, hexOuter, hexInner, hexRing, starH, starV });
    }
  }

  private initProjectilePools(): Record<RtProjectileKind, ProjectileVisual[]> {
    // Shared arrow sub-geometries oriented along local +X
    const shaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.024, 0.032, 0.72, 6));
    shaftGeo.rotateZ(-Math.PI / 2);
    const heavyShaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.84, 6));
    heavyShaftGeo.rotateZ(-Math.PI / 2);

    const headGeo = this.trackGeo(new THREE.ConeGeometry(0.068, 0.22, 4));
    headGeo.rotateZ(-Math.PI / 2);
    headGeo.translate(0.42, 0, 0);

    const heavyHeadGeo = this.trackGeo(new THREE.ConeGeometry(0.095, 0.28, 4));
    heavyHeadGeo.rotateZ(-Math.PI / 2);
    heavyHeadGeo.translate(0.48, 0, 0);

    const fletchGeo = this.trackGeo(new THREE.PlaneGeometry(0.22, 0.09));
    fletchGeo.translate(-0.28, 0, 0);

    const trailGeo = this.trackGeo(new THREE.ConeGeometry(0.09, 0.72, 8, 1, true));
    trailGeo.rotateZ(Math.PI / 2);
    trailGeo.translate(-0.18, 0, 0);

    const woodMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#6b472a', roughness: 0.82, metalness: 0.05 }));
    const darkWoodMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#452b18', roughness: 0.86, metalness: 0.08 }));
    const ironMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#a8b0bc', roughness: 0.32, metalness: 0.88 }));
    const fletchRegMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#d8cdb8', side: THREE.DoubleSide }));
    const fletchPoisonMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#6fe068', side: THREE.DoubleSide }));
    const fletchParaMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#6ce8ff', side: THREE.DoubleSide }));
    const fletchHeavyMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#d44c3c', side: THREE.DoubleSide }));

    const poisonTipMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.65, 2.35, 0.55), toneMapped: false })
    );
    const paraTipMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.65, 2.35, 2.55), toneMapped: false })
    );
    const poisonTrailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.35, 1.55, 0.35),
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
    );
    const paraTrailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.55, 1.85, 2.25),
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
    );

    const buildArrow = (kind: 'arrow_regular' | 'arrow_poison' | 'arrow_paralysis' | 'arrow_heavy'): ProjectileVisual => {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';
      const isHeavy = kind === 'arrow_heavy';
      const shaft = new THREE.Mesh(isHeavy ? heavyShaftGeo : shaftGeo, isHeavy ? darkWoodMat : woodMat);
      const tipMat =
        kind === 'arrow_poison' ? poisonTipMat : kind === 'arrow_paralysis' ? paraTipMat : ironMat;
      const head = new THREE.Mesh(isHeavy ? heavyHeadGeo : headGeo, tipMat);
      const fMat =
        kind === 'arrow_poison'
          ? fletchPoisonMat
          : kind === 'arrow_paralysis'
            ? fletchParaMat
            : kind === 'arrow_heavy'
              ? fletchHeavyMat
              : fletchRegMat;

      for (let v = 0; v < 3; v++) {
        const f = new THREE.Mesh(fletchGeo, fMat);
        f.rotation.x = (v / 3) * Math.PI * 2;
        g.add(f);
      }

      if (kind === 'arrow_poison') {
        g.add(new THREE.Mesh(trailGeo, poisonTrailMat));
      } else if (kind === 'arrow_paralysis') {
        g.add(new THREE.Mesh(trailGeo, paraTrailMat));
      }

      g.add(shaft, head);
      if (isHeavy) g.scale.setScalar(1.18);
      this.projectilesGroup.add(g);
      return { group: g };
    };

    // Fireball geometries
    const fbCoreGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 12, 12));
    const fbCoronaGeo = this.trackGeo(new THREE.SphereGeometry(0.32, 16, 14));
    const fbTailGeo = this.trackGeo(new THREE.ConeGeometry(0.24, 0.95, 10, 1, true));
    fbTailGeo.rotateZ(Math.PI / 2);
    fbTailGeo.translate(-0.42, 0, 0);

    const fbCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.1, 2.35, 0.95), toneMapped: false })
    );
    const fbTailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.2, 0.72, 0.08),
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
    );

    // Poison spit geometries
    const spitCoreGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 10, 10));
    const spitOuterGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.21, 2));
    const spitDropGeo = this.trackGeo(new THREE.SphereGeometry(0.055, 6, 6));
    const spitCoreMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 2.35, 0.52), toneMapped: false })
    );

    // Arcane bolt geometries
    const arcaneGeo = this.trackGeo(new THREE.OctahedronGeometry(0.18, 0));
    arcaneGeo.scale(1.9, 0.78, 0.78);
    const arcaneRingGeo = this.trackGeo(new THREE.TorusGeometry(0.26, 0.025, 6, 18));
    arcaneRingGeo.rotateY(Math.PI / 2);
    const arcaneTailGeo = this.trackGeo(new THREE.ConeGeometry(0.14, 0.85, 8, 1, true));
    arcaneTailGeo.rotateZ(Math.PI / 2);
    arcaneTailGeo.translate(-0.42, 0, 0);

    const arcaneRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.55, 1.95, 2.65),
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const arcaneTailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.15, 0.52, 2.35),
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
    );

    const result: Record<RtProjectileKind, ProjectileVisual[]> = {
      arrow_regular: [],
      arrow_poison: [],
      arrow_paralysis: [],
      arrow_heavy: [],
      fireball: [],
      flame_wave: [],
      poison_spit: [],
      arcane_bolt: [],
    };

    for (let i = 0; i < PROJ_CAPS.arrow_regular; i++) result.arrow_regular.push(buildArrow('arrow_regular'));
    for (let i = 0; i < PROJ_CAPS.arrow_poison; i++) result.arrow_poison.push(buildArrow('arrow_poison'));
    for (let i = 0; i < PROJ_CAPS.arrow_paralysis; i++) result.arrow_paralysis.push(buildArrow('arrow_paralysis'));
    for (let i = 0; i < PROJ_CAPS.arrow_heavy; i++) result.arrow_heavy.push(buildArrow('arrow_heavy'));

    for (let i = 0; i < PROJ_CAPS.fireball; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';
      const coronaMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FIREBALL_CORONA_VERT,
          fragmentShader: FIREBALL_CORONA_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          toneMapped: false,
          uniforms: { uTime: { value: 0 } },
        })
      );
      const core = new THREE.Mesh(fbCoreGeo, fbCoreMat);
      const corona = new THREE.Mesh(fbCoronaGeo, coronaMat);
      const tail = new THREE.Mesh(fbTailGeo, fbTailMat);
      g.add(core, corona, tail);
      this.projectilesGroup.add(g);
      result.fireball.push({ group: g, matPrimary: coronaMat, corona });
    }

    for (let i = 0; i < PROJ_CAPS.flame_wave; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';
      const waveMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: FLAME_WAVE_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          toneMapped: false,
          uniforms: {
            uTime: { value: 0 },
            uLifeFrac: { value: 0 },
          },
        })
      );
      const wall = new THREE.Mesh(this.flameWaveGeo, waveMat);
      wall.renderOrder = 19;
      g.add(wall);
      this.projectilesGroup.add(g);
      result.flame_wave.push({ group: g, matPrimary: waveMat });
    }

    for (let i = 0; i < PROJ_CAPS.poison_spit; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';
      const outerMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: POISON_SPIT_VERT,
          fragmentShader: POISON_SPIT_FRAG,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          uniforms: { uTime: { value: 0 } },
        })
      );
      const core = new THREE.Mesh(spitCoreGeo, spitCoreMat);
      const outer = new THREE.Mesh(spitOuterGeo, outerMat);
      const d1 = new THREE.Mesh(spitDropGeo, spitCoreMat);
      d1.position.set(-0.28, 0.06, 0.05);
      const d2 = new THREE.Mesh(spitDropGeo, spitCoreMat);
      d2.position.set(-0.44, -0.05, -0.04);
      d2.scale.setScalar(0.7);
      g.add(core, outer, d1, d2);
      this.projectilesGroup.add(g);
      result.poison_spit.push({ group: g, matPrimary: outerMat, spinner: outer });
    }

    for (let i = 0; i < PROJ_CAPS.arcane_bolt; i++) {
      const g = new THREE.Group();
      g.visible = false;
      g.rotation.order = 'YXZ';
      const coreMat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: ARCANE_CORE_FRAG,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          uniforms: { uTime: { value: 0 } },
        })
      );
      const spinner = new THREE.Group();
      const diamond = new THREE.Mesh(arcaneGeo, coreMat);
      const r1 = new THREE.Mesh(arcaneRingGeo, arcaneRingMat);
      const r2 = new THREE.Mesh(arcaneRingGeo, arcaneRingMat);
      r2.rotation.z = Math.PI / 3;
      r2.scale.setScalar(0.84);
      spinner.add(diamond, r1, r2);
      const tail = new THREE.Mesh(arcaneTailGeo, arcaneTailMat);
      g.add(spinner, tail);
      this.projectilesGroup.add(g);
      result.arcane_bolt.push({ group: g, matPrimary: coreMat, spinner });
    }

    return result;
  }

  private initHazardPools(): Record<RtHazardPool['kind'], PoolVisual[]> {
    const out: Record<RtHazardPool['kind'], PoolVisual[]> = {
      poison: [],
      fire: [],
      oil: [],
    };

    const mkPoolSurface = (frag: string, seed: number) =>
      this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: frag,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
          uniforms: {
            uTime: { value: 0 },
            uSeed: { value: seed },
            uAlpha: { value: 1 },
          },
        })
      );

    for (let i = 0; i < POOL_KIND_CAP; i++) {
      // Poison pool
      const pg = new THREE.Group();
      pg.visible = false;
      const pMat = mkPoolSurface(POOL_POISON_FRAG, i * 2.13);
      const pMesh = new THREE.Mesh(this.flatDiscGeo, pMat);
      pMesh.renderOrder = 6;
      pg.add(pMesh);
      this.poolsGroup.add(pg);
      out.poison.push({ group: pg, surfaceMat: pMat });

      // Fire pool (+ 3 rising flame tongue cards!)
      const fg = new THREE.Group();
      fg.visible = false;
      const fMat = mkPoolSurface(POOL_FIRE_FRAG, i * 1.91);
      const fMesh = new THREE.Mesh(this.flatDiscGeo, fMat);
      fMesh.renderOrder = 6;
      fg.add(fMesh);

      const tongues: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
      for (let t = 0; t < 3; t++) {
        const tm = this.trackMat(
          new THREE.ShaderMaterial({
            vertexShader: FLAT_LOCAL_VERT,
            fragmentShader: POOL_TONGUE_FRAG,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
            uniforms: {
              uTime: { value: 0 },
              uSeed: { value: i * 3.1 + t * 2.4 },
              uAlpha: { value: 1 },
            },
          })
        );
        const card = new THREE.Mesh(this.tongueGeo, tm);
        const a = (t / 3) * Math.PI * 2 + i * 0.7;
        card.position.set(Math.cos(a) * 0.28, 0.02, Math.sin(a) * 0.28);
        card.rotation.y = a + Math.PI * 0.5;
        card.renderOrder = 16;
        fg.add(card);
        tongues.push(card);
      }
      this.poolsGroup.add(fg);
      out.fire.push({ group: fg, surfaceMat: fMat, tongues });

      // Oil pool
      const og = new THREE.Group();
      og.visible = false;
      const oMat = mkPoolSurface(POOL_OIL_FRAG, i * 3.47);
      const oMesh = new THREE.Mesh(this.flatDiscGeo, oMat);
      oMesh.renderOrder = 5;
      og.add(oMesh);
      this.poolsGroup.add(og);
      out.oil.push({ group: og, surfaceMat: oMat });
    }

    return out;
  }

  private initDecals(): void {
    for (let i = 0; i < 3; i++) {
      const tex = this.trackTex(createBloodDecalTexture(11 + i * 29));
      this.bloodDecalMats.push(
        this.trackMat(
          new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          })
        )
      );
    }

    for (let i = 0; i < 2; i++) {
      const tex = this.trackTex(createScorchDecalTexture(53 + i * 43));
      this.scorchDecalMats.push(
        this.trackMat(
          new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            opacity: 0.90,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          })
        )
      );
    }

    const defaultMat = this.bloodDecalMats[0]!;
    for (let i = 0; i < DECAL_CAP; i++) {
      const m = new THREE.Mesh(this.flatUnitGeo, defaultMat);
      m.visible = false;
      m.renderOrder = 2;
      this.decalsGroup.add(m);
      this.decalMeshes.push(m);
    }
  }

  private initParticles(): THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const geo = this.trackGeo(new THREE.OctahedronGeometry(0.085, 0));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const mesh = new THREE.InstancedMesh(geo, mat, PARTICLE_CAPACITY);
    mesh.name = 'vfx_particles';
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.renderOrder = 28;

    const zeroColor = new THREE.Color(1, 1, 1);
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      mesh.setMatrixAt(i, zeroMat);
      mesh.setColorAt(i, zeroColor);
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 1,
        r: 1,
        g: 1,
        b: 1,
        size: 1,
        life: 0,
        maxLife: 1,
        spin: 0,
        phase: (i * 1.618) % (Math.PI * 2),
        ambientMode: 0,
      });
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  private initDustRings(): void {
    for (let i = 0; i < DUST_RING_CAP; i++) {
      const mat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: FLAT_LOCAL_VERT,
          fragmentShader: DUST_RING_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uColor: { value: new THREE.Color(0.62, 0.56, 0.46) },
            uLifeFrac: { value: 0 },
          },
        })
      );
      const mesh = new THREE.Mesh(this.flatDiscGeo, mat);
      mesh.visible = false;
      mesh.position.y = 0.062;
      mesh.renderOrder = 10;
      this.dustRingsGroup.add(mesh);
      this.dustRings.push({
        active: false,
        mesh,
        life: 0,
        maxLife: 0.4,
        startScale: 0.35,
        endScale: 1.5,
      });
    }
  }

  private initMist(): THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const geo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute('aMistParams', this.mistParamsAttr);

    const mat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: MIST_VERT,
        fragmentShader: MIST_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.105 },
        },
      })
    );

    const mesh = new THREE.InstancedMesh(geo, mat, MIST_CAP);
    mesh.name = 'vfx_mist';
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.renderOrder = 9;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const baseCol = new THREE.Color(0.55, 0.62, 0.72);
    for (let i = 0; i < MIST_CAP; i++) {
      mesh.setMatrixAt(i, zeroMat);
      mesh.setColorAt(i, baseCol);
      this.mistParamsData[i * 2] = 0;
      this.mistParamsData[i * 2 + 1] = i * 1.97;
      this.mistSlots.push({
        x: 0,
        y: 0.24,
        z: 0,
        vx: 0,
        vz: 0,
        scaleX: 4.5,
        scaleZ: 4.0,
        rotY: 0,
        rotSpeed: 0,
        life: 0,
        maxLife: 10,
        seed: i * 1.97,
      });
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.mistParamsAttr.needsUpdate = true;
    return mesh;
  }

  private initLightPool(): void {
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2);
      light.castShadow = false;
      this.lightsGroup.add(light);
      this.boundLights.push({
        light,
        active: false,
        targetX: 0,
        targetY: 0,
        targetHeight: 1.6,
        colorHex: 0xffffff,
        currentIntensity: 0,
        targetIntensity: 0,
        distance: 10,
        flicker: 0,
        phase: i * 1.93,
      });
    }

    for (let i = 0; i < MAX_LIGHT_CANDIDATES; i++) {
      this.lightCandidates.push({
        x: 0,
        y: 0,
        height: 1.6,
        colorHex: 0xffffff,
        intensity: 0,
        distance: 10,
        flicker: 0,
        priority: 0,
        score: 999999,
      });
    }

    for (let i = 0; i < MAX_EVENT_LIGHTS; i++) {
      this.eventLights.push({
        active: false,
        x: 0,
        y: 0,
        color: '#ffffff',
        intensity: 0,
        distance: 8,
        flicker: 0.2,
        priority: 2,
        life: 0,
        maxLife: 0.3,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Event Consumption (Bursts, Decals, Dust Rings, Flash Lights)
  // -------------------------------------------------------------------------

  private resolveEventPos(ev: RtEvent, rt: RealtimeState): { x: number; y: number } | null {
    if (ev.worldX !== undefined && ev.worldY !== undefined) {
      return { x: ev.worldX, y: ev.worldY };
    }
    if (ev.entityId) {
      for (let i = 0; i < rt.enemies.length; i++) {
        const e = rt.enemies[i];
        if (e && e.id === ev.entityId) {
          return { x: e.x, y: e.y };
        }
      }
    }
    if (ev.x !== undefined && ev.y !== undefined) {
      return { x: ev.x + 0.5, y: ev.y + 0.5 };
    }
    return null;
  }

  private spawnBurstParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    size: number,
    life: number,
    gravity: number,
    drag = 0.94
  ): void {
    const slot = this.particles[this.burstCursor];
    this.burstCursor++;
    if (this.burstCursor >= BURST_PARTICLE_END) this.burstCursor = BURST_PARTICLE_START;
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.r = r;
    slot.g = g;
    slot.b = b;
    slot.size = size;
    slot.life = life;
    slot.maxLife = Math.max(0.05, life);
    slot.gravity = gravity;
    slot.drag = drag;
    slot.spin = (Math.random() - 0.5) * 14;
    slot.ambientMode = 0;
  }

  private spawnRadialBurst(
    wx: number,
    wy: number,
    height: number,
    count: number,
    speedMin: number,
    speedMax: number,
    upMin: number,
    upMax: number,
    r: number,
    g: number,
    b: number,
    sizeMin: number,
    sizeMax: number,
    lifeMin: number,
    lifeMax: number,
    gravity: number,
    drag = 0.92
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speedMin + Math.random() * (speedMax - speedMin);
      const up = upMin + Math.random() * (upMax - upMin);
      const sz = sizeMin + Math.random() * (sizeMax - sizeMin);
      const lf = lifeMin + Math.random() * (lifeMax - lifeMin);
      this.spawnBurstParticle(
        wx + Math.cos(a) * 0.14,
        height + (Math.random() - 0.5) * 0.25,
        wy + Math.sin(a) * 0.14,
        Math.cos(a) * sp,
        up,
        Math.sin(a) * sp,
        r,
        g,
        b,
        sz,
        lf,
        gravity,
        drag
      );
    }
  }

  private spawnDecal(wx: number, wy: number, kind: 'blood' | 'scorch', size: number): void {
    const mesh = this.decalMeshes[this.decalCursor];
    const slotIdx = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % DECAL_CAP;
    if (!mesh) return;

    const mats = kind === 'blood' ? this.bloodDecalMats : this.scorchDecalMats;
    const mat = mats[slotIdx % mats.length];
    if (!mat) return;

    mesh.material = mat;
    mesh.position.set(wx, 0.014 + (slotIdx % 16) * 0.00025, wy);
    mesh.rotation.set(0, Math.random() * Math.PI * 2, 0);
    mesh.scale.setScalar(size);
    mesh.visible = true;
  }

  private spawnDustRing(wx: number, wy: number, startScale: number, endScale: number, maxLife: number, hex: string): void {
    const slot = this.dustRings[this.dustRingCursor];
    this.dustRingCursor = (this.dustRingCursor + 1) % DUST_RING_CAP;
    if (!slot) return;
    slot.active = true;
    slot.life = maxLife;
    slot.maxLife = Math.max(0.08, maxLife);
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.mesh.position.set(wx, 0.062, wy);
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.material.uniforms.uColor!.value.set(hex);
    slot.mesh.material.uniforms.uLifeFrac!.value = 0;
    slot.mesh.visible = true;
  }

  private spawnEventLight(
    wx: number,
    wy: number,
    color: string,
    intensity: number,
    distance: number,
    life: number,
    priority = 3.0
  ): void {
    const slot = this.eventLights[this.eventLightCursor];
    this.eventLightCursor = (this.eventLightCursor + 1) % MAX_EVENT_LIGHTS;
    if (!slot) return;
    slot.active = true;
    slot.x = wx;
    slot.y = wy;
    slot.color = color;
    slot.intensity = intensity;
    slot.distance = distance;
    slot.flicker = 0.16;
    slot.priority = priority;
    slot.life = life;
    slot.maxLife = Math.max(0.06, life);
  }

  consumeEvents(events: RtEvent[], rt: RealtimeState): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev) continue;
      const pos = this.resolveEventPos(ev, rt) ?? { x: rt.player.x, y: rt.player.y };

      switch (ev.type) {
        case 'DAMAGE': {
          let isDummy = false;
          let isBoss = false;
          if (ev.entityId) {
            for (let k = 0; k < rt.enemies.length; k++) {
              const en = rt.enemies[k];
              if (en && en.id === ev.entityId) {
                isDummy = en.isDummy;
                isBoss = en.isBoss;
                break;
              }
            }
          }
          if (isDummy) {
            // Wood splinters & straw dust for training dummy
            this.spawnRadialBurst(pos.x, pos.y, 0.95, 8, 1.4, 3.6, 1.2, 3.4, 0.72, 0.52, 0.30, 0.55, 0.95, 0.25, 0.48, 9.5);
          } else if (ev.amount === undefined || ev.amount > 0) {
            const count = ev.crit ? 14 : 9;
            // Non-blooming dark crimson blood drops
            this.spawnRadialBurst(pos.x, pos.y, 0.85, count, 1.5, 4.4, 1.5, 4.2, 0.62, 0.06, 0.08, 0.55, 1.05, 0.26, 0.56, 11.5);
            if (ev.crit) {
              // HDR golden-white sparks on crit
              this.spawnRadialBurst(pos.x, pos.y, 0.98, 10, 2.2, 5.5, 1.8, 4.8, 2.4, 1.9, 0.7, 0.48, 0.82, 0.16, 0.34, 8.5);
            }
            const decalSize = isBoss ? 1.05 + Math.random() * 0.45 : 0.62 + Math.random() * 0.42;
            this.spawnDecal(pos.x + (Math.random() - 0.5) * 0.35, pos.y + (Math.random() - 0.5) * 0.35, 'blood', decalSize);
          }
          break;
        }
        case 'PILLAR_STUN': {
          this.spawnRadialBurst(pos.x, pos.y, 0.7, 22, 2.0, 6.2, 2.2, 5.8, 0.58, 0.54, 0.48, 0.8, 1.65, 0.38, 0.82, 12.0);
          this.spawnRadialBurst(pos.x, pos.y, 1.25, 10, 1.6, 4.2, 2.5, 5.0, 2.5, 2.05, 0.72, 0.52, 0.88, 0.32, 0.58, 6.5);
          this.spawnDustRing(pos.x, pos.y, 0.45, 2.85, 0.55, '#8c806c');
          this.spawnEventLight(pos.x, pos.y, '#ffd87a', 4.5, 8.5, 0.28, 3.0);
          break;
        }
        case 'BLOCK': {
          // Perfect parry sparks + golden flash light!
          this.spawnRadialBurst(pos.x, pos.y, 1.05, 18, 2.5, 6.4, 1.8, 5.0, 2.8, 2.15, 0.72, 0.48, 0.9, 0.18, 0.42, 7.5);
          this.spawnEventLight(pos.x, pos.y, '#ffd85c', 6.0, 9.5, 0.25, 3.6);
          break;
        }
        case 'BLOCK_IMPACT': {
          this.spawnRadialBurst(pos.x, pos.y, 1.0, 9, 1.8, 4.5, 1.2, 3.5, 2.2, 1.95, 1.25, 0.42, 0.72, 0.14, 0.28, 8.5);
          break;
        }
        case 'DEFLECT': {
          this.spawnRadialBurst(pos.x, pos.y, 1.05, 26, 3.0, 7.4, 2.2, 6.0, 3.0, 2.45, 0.88, 0.52, 1.05, 0.22, 0.52, 6.8);
          this.spawnDustRing(pos.x, pos.y, 0.4, 2.4, 0.42, '#ffe082');
          this.spawnEventLight(pos.x, pos.y, '#ffe285', 7.5, 11.0, 0.34, 4.2);
          break;
        }
        case 'BARREL_BURST': {
          this.spawnRadialBurst(pos.x, pos.y, 0.55, 28, 2.4, 7.2, 2.8, 6.8, 2.6, 1.15, 0.18, 0.72, 1.48, 0.28, 0.68, 7.5);
          this.spawnRadialBurst(pos.x, pos.y, 0.85, 18, 1.0, 3.8, 1.8, 4.8, 0.16, 0.14, 0.13, 1.1, 2.1, 0.55, 1.15, -1.6, 0.96);
          this.spawnDecal(pos.x, pos.y, 'scorch', 2.45);
          this.spawnDustRing(pos.x, pos.y, 0.5, 3.25, 0.58, '#4d3a2c');
          this.spawnEventLight(pos.x, pos.y, '#ff7a1c', 9.0, 12.0, 0.42, 4.4);
          break;
        }
        case 'FIREBALL': {
          this.spawnRadialBurst(pos.x, pos.y, 0.65, 20, 1.8, 5.4, 1.8, 5.2, 2.55, 1.28, 0.22, 0.62, 1.2, 0.24, 0.52, 5.5);
          this.spawnRadialBurst(pos.x, pos.y, 0.75, 10, 0.8, 2.4, 1.2, 3.2, 0.18, 0.15, 0.14, 0.95, 1.75, 0.45, 0.9, -1.2);
          this.spawnDecal(pos.x, pos.y, 'scorch', 1.85);
          this.spawnDustRing(pos.x, pos.y, 0.4, 2.35, 0.46, '#5c3c28');
          this.spawnEventLight(pos.x, pos.y, '#ff8628', 7.5, 10.5, 0.36, 4.0);
          break;
        }
        case 'PLAYER_DEATH': {
          this.spawnRadialBurst(pos.x, pos.y, 0.75, 24, 0.6, 2.6, 0.8, 3.2, 1.25, 0.14, 0.18, 0.75, 1.35, 0.75, 1.45, -1.4, 0.97);
          this.spawnRadialBurst(pos.x, pos.y, 0.5, 14, 0.5, 2.2, 1.0, 2.8, 0.18, 0.15, 0.16, 0.85, 1.5, 0.9, 1.6, -1.0, 0.97);
          this.spawnDecal(pos.x, pos.y, 'blood', 1.55);
          this.spawnEventLight(pos.x, pos.y, '#d62436', 5.5, 10.0, 0.85, 4.0);
          break;
        }
        case 'BOSS_PHASE': {
          this.spawnRadialBurst(pos.x, pos.y, 1.15, 30, 2.6, 7.6, 1.5, 5.4, 2.35, 0.36, 0.28, 0.68, 1.32, 0.38, 0.78, 4.2);
          this.spawnDustRing(pos.x, pos.y, 0.6, 4.2, 0.68, '#7a2c2e');
          this.spawnEventLight(pos.x, pos.y, '#ff3a48', 8.5, 14.0, 0.55, 4.5);
          break;
        }
        case 'LEVEL_UP': {
          for (let k = 0; k < 28; k++) {
            const a = (k / 28) * Math.PI * 2;
            const rr = 0.45 + Math.random() * 0.6;
            const isGold = k % 2 === 0;
            this.spawnBurstParticle(
              pos.x + Math.cos(a) * rr,
              0.2 + Math.random() * 0.5,
              pos.y + Math.sin(a) * rr,
              Math.cos(a) * 1.1,
              2.2 + Math.random() * 3.0,
              Math.sin(a) * 1.1,
              isGold ? 2.65 : 0.65,
              isGold ? 2.15 : 2.35,
              isGold ? 0.68 : 1.55,
              0.68 + Math.random() * 0.45,
              0.7 + Math.random() * 0.55,
              -0.8,
              0.96
            );
          }
          this.spawnDustRing(pos.x, pos.y, 0.35, 2.6, 0.62, '#d8c274');
          this.spawnEventLight(pos.x, pos.y, '#ffe47c', 7.5, 11.0, 0.65, 4.2);
          break;
        }
        case 'SHOVE_IMPACT':
        case 'BARRICADE_BREAK': {
          this.spawnRadialBurst(pos.x, pos.y, 0.75, 12, 1.5, 4.2, 1.2, 3.6, 0.64, 0.48, 0.34, 0.65, 1.1, 0.25, 0.55, 9.5);
          this.spawnDustRing(pos.x, pos.y, 0.3, 1.65, 0.38, '#7a6c58');
          break;
        }
        case 'HEAL': {
          this.spawnRadialBurst(pos.x, pos.y, 0.4, 12, 0.4, 1.2, 1.4, 3.2, 0.52, 2.05, 1.42, 0.52, 0.85, 0.48, 0.88, -0.5, 0.96);
          break;
        }
        case 'TRAP_FIRE': {
          this.spawnRadialBurst(pos.x, pos.y, 0.45, 10, 1.2, 3.6, 1.6, 4.0, 1.95, 1.25, 0.42, 0.45, 0.8, 0.2, 0.42, 9.0);
          break;
        }
        case 'SECRET_OPEN': {
          this.spawnRadialBurst(pos.x, pos.y, 0.95, 16, 0.6, 2.2, 0.6, 2.4, 0.58, 0.52, 0.46, 0.9, 1.6, 0.55, 1.05, 3.5);
          this.spawnEventLight(pos.x, pos.y, '#98a6ff', 3.5, 8.0, 0.45, 2.5);
          break;
        }
        default:
          break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Per-Frame Update (Zero heap allocations!)
  // -------------------------------------------------------------------------

  update(rt: RealtimeState, camFocus: THREE.Vector3, baseLights: LightRequest[], dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.08);
    this.elapsed += safeDt;

    // Detect player dash start to spawn crisp ground dust ring
    if (rt.player.dashTimer > this.prevPlayerDashTimer + 0.02) {
      this.spawnDustRing(rt.player.x, rt.player.y, 0.28, 1.55, 0.36, '#908474');
      this.spawnRadialBurst(rt.player.x, rt.player.y, 0.2, 7, 1.0, 2.6, 0.4, 1.4, 0.62, 0.58, 0.50, 0.52, 0.9, 0.2, 0.38, 1.5);
    }
    this.prevPlayerDashTimer = rt.player.dashTimer;

    this.updateTelegraphs(rt.telegraphs);
    this.updateSlashArcs(rt.slashArcs);
    this.updateProjectiles(rt.projectiles, safeDt);
    this.updateHazardPools(rt.pools);
    this.updateDustRings(safeDt);
    this.updateMist(rt, camFocus, safeDt);
    this.updateParticles(rt, camFocus, safeDt);
    this.updateDynamicLights(rt, camFocus, baseLights, safeDt);
  }

  private updateTelegraphs(telegraphs: RtTelegraph[]): void {
    let iCone = 0;
    let iCircle = 0;
    let iLine = 0;
    let iRing = 0;
    let iAinshar = 0;

    for (let i = 0; i < telegraphs.length; i++) {
      const tg = telegraphs[i];
      if (!tg) continue;
      const palette = TELEGRAPH_PALETTES[tg.color];
      const progress = Math.min(1, Math.max(0, tg.elapsed / Math.max(0.001, tg.duration)));
      const alpha = tg.resolved ? Math.max(0, 1 - Math.max(0, (tg.elapsed - tg.duration) * 4)) : 1.0;

      if (tg.shape === 'cone') {
        if (iCone >= this.conePool.length) continue;
        const m = this.conePool[iCone++]!;
        m.visible = alpha > 0.01;
        m.position.set(tg.x, 0.072, tg.y);
        m.rotation.set(0, aimAngleToYaw(tg.angle), 0);
        m.scale.set(tg.radius, 1, tg.radius);
        const u = m.material.uniforms;
        u.uColor!.value.copy(palette.core);
        u.uEdgeColor!.value.copy(palette.edge);
        u.uDeepColor!.value.copy(palette.deep);
        u.uProgress!.value = progress;
        u.uArcRad!.value = tg.arcRad ?? 1.2;
        u.uTime!.value = this.elapsed;
        u.uAlpha!.value = alpha;
      } else if (tg.shape === 'circle') {
        if (iCircle >= this.circlePool.length) continue;
        const m = this.circlePool[iCircle++]!;
        m.visible = alpha > 0.01;
        m.position.set(tg.x, 0.068, tg.y);
        m.rotation.set(0, 0, 0);
        m.scale.set(tg.radius, 1, tg.radius);
        const u = m.material.uniforms;
        u.uColor!.value.copy(palette.core);
        u.uEdgeColor!.value.copy(palette.edge);
        u.uDeepColor!.value.copy(palette.deep);
        u.uProgress!.value = progress;
        u.uTime!.value = this.elapsed;
        u.uAlpha!.value = alpha;
      } else if (tg.shape === 'line') {
        if (iLine >= this.linePool.length) continue;
        const m = this.linePool[iLine++]!;
        const w = tg.width ?? 1.0;
        m.visible = alpha > 0.01;
        m.position.set(tg.x, 0.076, tg.y);
        m.rotation.set(0, aimAngleToYaw(tg.angle), 0);
        m.scale.set(tg.radius, 1, w);
        const u = m.material.uniforms;
        u.uColor!.value.copy(palette.core);
        u.uEdgeColor!.value.copy(palette.edge);
        u.uDeepColor!.value.copy(palette.deep);
        u.uProgress!.value = progress;
        u.uLength!.value = tg.radius;
        u.uWidth!.value = w;
        u.uTime!.value = this.elapsed;
        u.uAlpha!.value = alpha;
      } else if (tg.shape === 'ring') {
        if (iRing >= this.ringPool.length) continue;
        const m = this.ringPool[iRing++]!;
        const innerFrac = Math.min(0.92, Math.max(0.05, (tg.innerRadius ?? tg.radius * 0.45) / Math.max(0.1, tg.radius)));
        m.visible = alpha > 0.01;
        m.position.set(tg.x, 0.064, tg.y);
        m.rotation.set(0, 0, 0);
        m.scale.set(tg.radius, 1, tg.radius);
        const u = m.material.uniforms;
        u.uColor!.value.copy(palette.core);
        u.uEdgeColor!.value.copy(palette.edge);
        u.uDeepColor!.value.copy(palette.deep);
        u.uProgress!.value = progress;
        u.uInnerFrac!.value = innerFrac;
        u.uTime!.value = this.elapsed;
        u.uAlpha!.value = alpha;
      } else if (tg.shape === 'ainshar_beam') {
        if (iAinshar >= this.ainsharPool.length) continue;
        const vis = this.ainsharPool[iAinshar++]!;
        vis.group.visible = alpha > 0.01;
        vis.group.position.set(tg.x, 0, tg.y);
        const colScale = tg.radius * 0.56;
        vis.group.scale.set(colScale, 1, colScale);
        vis.group.rotation.y = this.elapsed * 0.85;
        vis.sigilMesh.rotation.y = -this.elapsed * 1.4;
        vis.ringMesh.position.y = 0.25 + progress * 4.4;
        vis.ringMesh.scale.setScalar(1.18 - progress * 0.22);
        vis.haloMesh.rotation.z = this.elapsed * 1.2;

        vis.outerMat.uniforms.uTime!.value = this.elapsed;
        vis.outerMat.uniforms.uProgress!.value = progress;
        vis.outerMat.uniforms.uAlpha!.value = alpha;
        vis.coreMat.uniforms.uTime!.value = this.elapsed;
        vis.coreMat.uniforms.uProgress!.value = progress;
        vis.coreMat.uniforms.uAlpha!.value = alpha;
        vis.sigilMat.uniforms.uTime!.value = this.elapsed;
        vis.sigilMat.uniforms.uProgress!.value = progress;
        vis.sigilMat.uniforms.uAlpha!.value = alpha;
      }
    }

    for (let i = iCone; i < this.conePool.length; i++) this.conePool[i]!.visible = false;
    for (let i = iCircle; i < this.circlePool.length; i++) this.circlePool[i]!.visible = false;
    for (let i = iLine; i < this.linePool.length; i++) this.linePool[i]!.visible = false;
    for (let i = iRing; i < this.ringPool.length; i++) this.ringPool[i]!.visible = false;
    for (let i = iAinshar; i < this.ainsharPool.length; i++) this.ainsharPool[i]!.group.visible = false;
  }

  private hasSeenSlam(id: string): boolean {
    for (let i = 0; i < this.seenSlamArcIds.length; i++) {
      if (this.seenSlamArcIds[i] === id) return true;
    }
    this.seenSlamArcIds[this.seenSlamCursor] = id;
    this.seenSlamCursor = (this.seenSlamCursor + 1) % this.seenSlamArcIds.length;
    return false;
  }

  private updateSlashArcs(arcs: RtSlashArc[]): void {
    let iSlash = 0;
    let iThrust = 0;
    let iSlam = 0;
    let iBite = 0;
    let iParry = 0;

    for (let i = 0; i < arcs.length; i++) {
      const arc = arcs[i];
      if (!arc) continue;
      const lifeFrac = Math.min(1, Math.max(0, 1 - arc.life / Math.max(0.001, arc.maxLife)));
      parseColorRgb(arc.color, this._color);
      parseColorRgb(arc.coreColor, this._colorCore);

      if (arc.style === 'slash') {
        if (iSlash >= this.slashPool.length) continue;
        const m = this.slashPool[iSlash++]!;
        m.visible = true;
        m.position.set(arc.x, 0, arc.y);
        m.rotation.set(0, aimAngleToYaw(arc.angle), 0);
        const u = m.material.uniforms;
        // STRICTLY take arc.arcRad from core — NO hardcoded 250°!
        u.uArcRad!.value = arc.arcRad;
        u.uRadius!.value = arc.radius;
        u.uFlip!.value = arc.flip ? 1 : 0;
        u.uComboTilt!.value = arc.comboStep === 2 ? 0.45 : 1.0;
        u.uLifeFrac!.value = lifeFrac;
        u.uColor!.value.copy(this._color);
        u.uCoreColor!.value.copy(this._colorCore);
      } else if (arc.style === 'thrust') {
        if (iThrust >= this.thrustPool.length) continue;
        const g = this.thrustPool[iThrust]!;
        const mat = this.thrustMats[iThrust]!;
        iThrust++;
        g.visible = true;
        g.position.set(arc.x, 0.92, arc.y);
        g.rotation.set(0, aimAngleToYaw(arc.angle), 0);
        g.scale.set(arc.radius * (1 + lifeFrac * 0.08), 1, 1);
        mat.uniforms.uColor!.value.copy(this._color);
        mat.uniforms.uCoreColor!.value.copy(this._colorCore);
        mat.uniforms.uLifeFrac!.value = lifeFrac;
      } else if (arc.style === 'slam') {
        if (iSlam >= this.slamPool.length) continue;
        const vis = this.slamPool[iSlam++]!;
        vis.group.visible = true;
        vis.group.position.set(arc.x, 0, arc.y);
        vis.group.rotation.set(0, aimAngleToYaw(arc.angle), 0);
        const radScale = arc.radius * (0.45 + 0.65 * Math.min(1, lifeFrac * 1.4));
        vis.group.scale.set(radScale, 1, radScale);
        vis.crestMesh.scale.set(1, Math.sin(lifeFrac * Math.PI) * 1.15 + 0.15, 1);

        vis.ringMat.uniforms.uColor!.value.copy(this._color);
        vis.ringMat.uniforms.uCoreColor!.value.copy(this._colorCore);
        vis.ringMat.uniforms.uArcRad!.value = arc.arcRad;
        vis.ringMat.uniforms.uLifeFrac!.value = lifeFrac;

        vis.crestMat.uniforms.uColor!.value.copy(this._color);
        vis.crestMat.uniforms.uCoreColor!.value.copy(this._colorCore);
        vis.crestMat.uniforms.uLifeFrac!.value = lifeFrac;

        if (!this.hasSeenSlam(arc.id)) {
          this.spawnDustRing(arc.x, arc.y, 0.35, arc.radius * 1.25, 0.45, '#8f7d65');
          this.spawnEventLight(arc.x, arc.y, arc.color, 4.2, 7.5, 0.22, 2.4);
        }
      } else if (arc.style === 'bite') {
        if (iBite >= this.bitePool.length) continue;
        const vis = this.bitePool[iBite++]!;
        vis.group.visible = true;
        const fwd = Math.min(arc.radius * 0.56, 1.05);
        vis.group.position.set(
          arc.x + Math.cos(arc.angle) * fwd,
          0.62,
          arc.y + Math.sin(arc.angle) * fwd
        );
        vis.group.rotation.set(0, aimAngleToYaw(arc.angle), 0.30);
        const widthScale = Math.max(0.65, Math.min(1.65, arc.radius * 0.72));
        vis.group.scale.setScalar(widthScale);
        // Upper & lower curved fangs snap shut cleanly as lifeFrac goes 0 -> 0.55!
        const snap = 1 - Math.pow(Math.min(1, lifeFrac * 1.85), 2);
        const gap = snap * 0.38;
        vis.upperJaw.position.y = gap;
        vis.lowerJaw.position.y = -gap;
        vis.upperJaw.rotation.z = -snap * 0.42;
        vis.lowerJaw.rotation.z = snap * 0.42;

        vis.upperMat.uniforms.uColor!.value.copy(this._color);
        vis.upperMat.uniforms.uCoreColor!.value.copy(this._colorCore);
        vis.upperMat.uniforms.uLifeFrac!.value = lifeFrac;
        vis.lowerMat.uniforms.uColor!.value.copy(this._color);
        vis.lowerMat.uniforms.uCoreColor!.value.copy(this._colorCore);
        vis.lowerMat.uniforms.uLifeFrac!.value = lifeFrac;
      } else if (arc.style === 'parry') {
        if (iParry >= this.parryPool.length) continue;
        const vis = this.parryPool[iParry++]!;
        vis.group.visible = true;
        const fwd = 0.72;
        vis.group.position.set(
          arc.x + Math.cos(arc.angle) * fwd,
          1.05,
          arc.y + Math.sin(arc.angle) * fwd
        );
        vis.group.rotation.set(0, aimAngleToYaw(arc.angle), 0.30);
        const fade = 1 - lifeFrac;
        const bloom = 0.72 + lifeFrac * 0.65;
        vis.hexOuter.scale.setScalar(bloom);
        vis.hexOuter.rotation.x = lifeFrac * Math.PI * 0.65;
        vis.hexOuter.material.opacity = fade * 0.96;

        vis.hexInner.scale.setScalar(0.85 + lifeFrac * 0.4);
        vis.hexInner.rotation.x = -lifeFrac * Math.PI * 1.0;
        vis.hexInner.material.opacity = fade * 0.98;

        vis.hexRing.scale.setScalar(0.75 + lifeFrac * 1.35);
        vis.hexRing.rotation.x = lifeFrac * 0.8;
        vis.hexRing.material.opacity = fade * 0.78;

        const starScale = (1 - Math.abs(lifeFrac * 2 - 1)) * 1.2 + 0.35;
        vis.starH.scale.set(1, starScale, 1);
        vis.starV.scale.set(1, starScale, 1);
        vis.starH.material.opacity = fade * 0.92;
        vis.starV.material.opacity = fade * 0.92;
      }
    }

    for (let i = iSlash; i < this.slashPool.length; i++) this.slashPool[i]!.visible = false;
    for (let i = iThrust; i < this.thrustPool.length; i++) this.thrustPool[i]!.visible = false;
    for (let i = iSlam; i < this.slamPool.length; i++) this.slamPool[i]!.group.visible = false;
    for (let i = iBite; i < this.bitePool.length; i++) this.bitePool[i]!.group.visible = false;
    for (let i = iParry; i < this.parryPool.length; i++) this.parryPool[i]!.group.visible = false;
  }

  private updateProjectiles(projectiles: RtProjectile[], dt: number): void {
    const used: Record<RtProjectileKind, number> = {
      arrow_regular: 0,
      arrow_poison: 0,
      arrow_paralysis: 0,
      arrow_heavy: 0,
      fireball: 0,
      flame_wave: 0,
      poison_spit: 0,
      arcane_bolt: 0,
    };

    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p) continue;
      const pool = this.projPools[p.kind];
      const idx = used[p.kind];
      if (!pool || idx >= pool.length) continue;
      used[p.kind] = idx + 1;

      const vis = pool[idx]!;
      vis.group.visible = true;
      const dirAngle = p.vx !== 0 || p.vy !== 0 ? Math.atan2(p.vy, p.vx) : p.angle;
      const y = p.kind === 'flame_wave' ? 0.14 : p.kind === 'poison_spit' ? 0.78 : 0.92;
      vis.group.position.set(p.x, y, p.y);
      vis.group.rotation.set(0, aimAngleToYaw(dirAngle), 0);

      const lifeFrac = Math.min(1, Math.max(0, 1 - p.life / Math.max(0.001, p.maxLife)));

      if (vis.matPrimary && 'uniforms' in vis.matPrimary) {
        if (vis.matPrimary.uniforms.uTime) vis.matPrimary.uniforms.uTime.value = this.elapsed;
        if (vis.matPrimary.uniforms.uLifeFrac) vis.matPrimary.uniforms.uLifeFrac.value = lifeFrac;
      }

      if (p.kind === 'arcane_bolt' && vis.spinner) {
        vis.spinner.rotation.x += dt * 11.5;
      } else if (p.kind === 'fireball' && vis.corona) {
        vis.corona.rotation.x += dt * 6.0;
        vis.corona.rotation.y += dt * 4.5;
      } else if (p.kind === 'poison_spit' && vis.spinner) {
        vis.spinner.rotation.z += dt * 5.2;
      }
    }

    const kinds: RtProjectileKind[] = [
      'arrow_regular',
      'arrow_poison',
      'arrow_paralysis',
      'arrow_heavy',
      'fireball',
      'flame_wave',
      'poison_spit',
      'arcane_bolt',
    ];
    for (let k = 0; k < kinds.length; k++) {
      const kind = kinds[k]!;
      const pool = this.projPools[kind];
      for (let i = used[kind]; i < pool.length; i++) {
        pool[i]!.group.visible = false;
      }
    }
  }

  private updateHazardPools(pools: RtHazardPool[]): void {
    let iPoison = 0;
    let iFire = 0;
    let iOil = 0;

    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      if (!p) continue;
      const age = Math.max(0, p.maxLife - p.life);
      const fadeIn = Math.min(1, age / 0.25);
      const fadeOut = Math.min(1, p.life / 0.55);
      const alpha = fadeIn * fadeOut;

      if (p.kind === 'poison') {
        if (iPoison >= this.hazardPools.poison.length) continue;
        const vis = this.hazardPools.poison[iPoison++]!;
        vis.group.visible = alpha > 0.01;
        vis.group.position.set(p.x, 0.026, p.y);
        vis.group.scale.set(p.radius, 1, p.radius);
        vis.surfaceMat.uniforms.uTime!.value = this.elapsed;
        vis.surfaceMat.uniforms.uAlpha!.value = alpha;
      } else if (p.kind === 'fire') {
        if (iFire >= this.hazardPools.fire.length) continue;
        const vis = this.hazardPools.fire[iFire++]!;
        vis.group.visible = alpha > 0.01;
        vis.group.position.set(p.x, 0.028, p.y);
        vis.group.scale.set(p.radius, 0.85 + 0.2 * p.radius, p.radius);
        vis.surfaceMat.uniforms.uTime!.value = this.elapsed;
        vis.surfaceMat.uniforms.uAlpha!.value = alpha;
        if (vis.tongues) {
          for (let t = 0; t < vis.tongues.length; t++) {
            const card = vis.tongues[t]!;
            card.material.uniforms.uTime!.value = this.elapsed;
            card.material.uniforms.uAlpha!.value = alpha;
          }
        }
      } else if (p.kind === 'oil') {
        if (iOil >= this.hazardPools.oil.length) continue;
        const vis = this.hazardPools.oil[iOil++]!;
        vis.group.visible = alpha > 0.01;
        vis.group.position.set(p.x, 0.022, p.y);
        vis.group.scale.set(p.radius, 1, p.radius);
        vis.surfaceMat.uniforms.uTime!.value = this.elapsed;
        vis.surfaceMat.uniforms.uAlpha!.value = alpha;
      }
    }

    for (let i = iPoison; i < this.hazardPools.poison.length; i++) this.hazardPools.poison[i]!.group.visible = false;
    for (let i = iFire; i < this.hazardPools.fire.length; i++) this.hazardPools.fire[i]!.group.visible = false;
    for (let i = iOil; i < this.hazardPools.oil.length; i++) this.hazardPools.oil[i]!.group.visible = false;
  }

  private updateDustRings(dt: number): void {
    for (let i = 0; i < this.dustRings.length; i++) {
      const slot = this.dustRings[i];
      if (!slot || !slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const frac = 1 - slot.life / slot.maxLife;
      const eased = 1 - Math.pow(1 - frac, 2);
      const s = slot.startScale + (slot.endScale - slot.startScale) * eased;
      slot.mesh.scale.setScalar(s);
      slot.mesh.material.uniforms.uLifeFrac!.value = frac;
    }
  }

  private updateMist(rt: RealtimeState, camFocus: THREE.Vector3, dt: number): void {
    const sector = rt.core.currentSector;
    const isBossSector = sector === 'boss_arena' || sector === 'boss_antechamber';
    const isSpring = sector === 'life_spring';
    const isVillage = sector === 'village' || sector === 'shop';
    const isDeep = sector === 'deep_warrens';

    if (isBossSector) {
      this._color.setRGB(0.42, 0.14, 0.18);
      this.mistMesh.material.uniforms.uOpacity!.value = 0.12;
    } else if (isSpring) {
      this._color.setRGB(0.24, 0.68, 0.62);
      this.mistMesh.material.uniforms.uOpacity!.value = 0.125;
    } else if (isVillage) {
      this._color.setRGB(0.68, 0.56, 0.42);
      this.mistMesh.material.uniforms.uOpacity!.value = 0.085;
    } else if (isDeep) {
      this._color.setRGB(0.32, 0.46, 0.28);
      this.mistMesh.material.uniforms.uOpacity!.value = 0.115;
    } else {
      this._color.setRGB(0.38, 0.46, 0.60);
      this.mistMesh.material.uniforms.uOpacity!.value = 0.10;
    }

    const spanX = 28;
    const spanZ = 24;
    if (!this.mistSeedInit) {
      this.mistSeedInit = true;
      for (let i = 0; i < MIST_CAP; i++) {
        const s = this.mistSlots[i]!;
        s.x = camFocus.x + (hash2d(i, 1, 131) - 0.5) * spanX;
        s.y = 0.16 + hash2d(i, 2, 137) * 0.36;
        s.z = camFocus.z + (hash2d(i, 3, 139) - 0.5) * spanZ;
        s.vx = (hash2d(i, 4, 149) - 0.5) * 0.55;
        s.vz = (hash2d(i, 5, 151) - 0.5) * 0.38;
        s.scaleX = 3.8 + hash2d(i, 6, 157) * 3.6;
        s.scaleZ = 3.2 + hash2d(i, 7, 163) * 3.0;
        s.rotY = hash2d(i, 8, 167) * Math.PI * 2;
        s.rotSpeed = (hash2d(i, 9, 173) - 0.5) * 0.09;
        s.maxLife = 7.5 + hash2d(i, 10, 179) * 5.0;
        s.life = hash2d(i, 11, 181) * s.maxLife;
      }
    }

    this.mistMesh.material.uniforms.uTime!.value = this.elapsed;

    for (let i = 0; i < MIST_CAP; i++) {
      const s = this.mistSlots[i]!;
      s.life += dt;
      if (s.life >= s.maxLife) s.life -= s.maxLife;

      s.x += (s.vx + Math.sin(this.elapsed * 0.25 + s.seed) * 0.14) * dt;
      s.z += (s.vz + Math.cos(this.elapsed * 0.22 + s.seed) * 0.10) * dt;
      s.rotY += s.rotSpeed * dt;

      if (s.x - camFocus.x > spanX * 0.5) s.x -= spanX;
      if (s.x - camFocus.x < -spanX * 0.5) s.x += spanX;
      if (s.z - camFocus.z > spanZ * 0.5) s.z -= spanZ;
      if (s.z - camFocus.z < -spanZ * 0.5) s.z += spanZ;

      const phaseT = s.life / s.maxLife;
      const fadeEnv = Math.sin(phaseT * Math.PI);
      const pulse = 0.85 + 0.15 * Math.sin(this.elapsed * 0.65 + s.seed);
      this.mistParamsData[i * 2] = fadeEnv * pulse;
      this.mistParamsData[i * 2 + 1] = s.seed;

      this._vA.set(s.x, s.y + Math.sin(this.elapsed * 0.4 + s.seed) * 0.04, s.z);
      this._euler.set(0.06 * Math.sin(s.seed), s.rotY, 0.05 * Math.cos(s.seed));
      this._qA.setFromEuler(this._euler);
      this._vB.set(s.scaleX * (0.92 + 0.14 * fadeEnv), 1, s.scaleZ * (0.92 + 0.14 * fadeEnv));
      this._mat4.compose(this._vA, this._qA, this._vB);
      this.mistMesh.setMatrixAt(i, this._mat4);
      this.mistMesh.setColorAt(i, this._color);
    }

    this.mistMesh.instanceMatrix.needsUpdate = true;
    if (this.mistMesh.instanceColor) this.mistMesh.instanceColor.needsUpdate = true;
    this.mistParamsAttr.needsUpdate = true;
  }

  private updateParticles(rt: RealtimeState, camFocus: THREE.Vector3, dt: number): void {
    const sector = rt.core.currentSector;
    const isBossSector = sector === 'boss_arena' || sector === 'boss_antechamber';
    const isSpring = sector === 'life_spring';
    const isVillage = sector === 'village' || sector === 'shop';
    const isDeep = sector === 'deep_warrens';

    // Initialize ambient floating motes cleanly once
    if (!this.ambientSeedInit) {
      this.ambientSeedInit = true;
      for (let i = AMBIENT_PARTICLE_START; i < PARTICLE_CAPACITY; i++) {
        const s = this.particles[i]!;
        const idx = i - AMBIENT_PARTICLE_START;
        s.active = true;
        s.x = camFocus.x + (hash2d(idx, 1, 7) - 0.5) * 26;
        s.y = 0.4 + hash2d(idx, 2, 13) * 4.2;
        s.z = camFocus.z + (hash2d(idx, 3, 19) - 0.5) * 24;
        s.vx = (hash2d(idx, 4, 23) - 0.5) * 0.28;
        s.vy = 0.16 + hash2d(idx, 5, 29) * 0.36;
        s.vz = (hash2d(idx, 6, 31) - 0.5) * 0.28;
        s.size = 0.34 + hash2d(idx, 7, 37) * 0.36;
        s.life = 1;
        s.maxLife = 1;
        s.ambientMode = idx % 3 === 0 ? 1 : 2;
      }
    }

    // 1. Mirror rt.particles (0..119)
    const mirrorCount = Math.min(MIRROR_PARTICLE_END, rt.particles.length);
    for (let i = 0; i < mirrorCount; i++) {
      const rp = rt.particles[i];
      const slot = this.particles[i]!;
      if (!rp) {
        slot.active = false;
        continue;
      }
      const lifeFrac = Math.max(0, rp.life / Math.max(0.001, rp.maxLife));
      parseColorRgb(rp.color, this._color);
      // Slight HDR push on bright glowing core particles while keeping dark dust muted
      const lum = this._color.r * 0.299 + this._color.g * 0.587 + this._color.b * 0.114;
      const boost = lum > 0.48 ? 1.65 : 1.0;

      const sScale = Math.max(0.25, rp.size * 0.22) * (0.45 + 0.75 * lifeFrac);
      this._vA.set(rp.x, 0.55 + Math.abs(Math.sin(this.elapsed * 4 + i)) * 0.25 + (1 - lifeFrac) * 0.35, rp.y);
      this._euler.set(this.elapsed * 2 + i, this.elapsed * 3, 0);
      this._qA.setFromEuler(this._euler);
      this._vB.setScalar(sScale);
      this._mat4.compose(this._vA, this._qA, this._vB);
      this.particleMesh.setMatrixAt(i, this._mat4);
      this._color.multiplyScalar(boost);
      this.particleMesh.setColorAt(i, this._color);
    }
    // Clear remaining mirror slots
    this._mat4.makeScale(0, 0, 0);
    for (let i = mirrorCount; i < MIRROR_PARTICLE_END; i++) {
      this.particleMesh.setMatrixAt(i, this._mat4);
    }

    // 2. Step burst particle pool (120..509)
    for (let i = BURST_PARTICLE_START; i < BURST_PARTICLE_END; i++) {
      const slot = this.particles[i]!;
      if (!slot.active) {
        this._mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this._mat4);
        continue;
      }
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        this._mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this._mat4);
        continue;
      }
      const dragPow = Math.pow(slot.drag, dt * 60);
      slot.vx *= dragPow;
      slot.vz *= dragPow;
      slot.vy -= slot.gravity * dt;
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt;
      if (slot.y < 0.05) {
        slot.y = 0.05;
        slot.vy = Math.abs(slot.vy) * 0.28;
        slot.vx *= 0.65;
        slot.vz *= 0.65;
      }

      const lf = slot.life / slot.maxLife;
      const sc = slot.size * Math.min(1, lf * 1.9);
      this._vA.set(slot.x, slot.y, slot.z);
      this._euler.set(this.elapsed * slot.spin, slot.phase + this.elapsed * 3.5, 0);
      this._qA.setFromEuler(this._euler);
      this._vB.setScalar(sc);
      this._mat4.compose(this._vA, this._qA, this._vB);
      this.particleMesh.setMatrixAt(i, this._mat4);

      this._color.setRGB(slot.r, slot.g, slot.b);
      this.particleMesh.setColorAt(i, this._color);
    }

    // 3. Soft ambient floating embers / dust motes around camFocus (510..599)
    const spanX = 26;
    const spanZ = 22;
    for (let i = AMBIENT_PARTICLE_START; i < PARTICLE_CAPACITY; i++) {
      const slot = this.particles[i]!;
      const isEmber = slot.ambientMode === 1;
      slot.x += (slot.vx + Math.sin(this.elapsed * 0.9 + slot.phase) * 0.22) * dt;
      slot.z += (slot.vz + Math.cos(this.elapsed * 0.8 + slot.phase) * 0.18) * dt;
      slot.y += (isEmber ? slot.vy * 1.45 : slot.vy * 0.35 + Math.sin(this.elapsed * 1.1 + slot.phase) * 0.12) * dt;

      // Wrap gracefully around camFocus so motes are always present where player walks
      if (slot.x - camFocus.x > spanX * 0.5) slot.x -= spanX;
      if (slot.x - camFocus.x < -spanX * 0.5) slot.x += spanX;
      if (slot.z - camFocus.z > spanZ * 0.5) slot.z -= spanZ;
      if (slot.z - camFocus.z < -spanZ * 0.5) slot.z += spanZ;
      if (slot.y > 4.6) slot.y = 0.25;
      if (slot.y < 0.15) slot.y = 4.2;

      const twinkle = 0.62 + 0.38 * Math.sin(this.elapsed * (isEmber ? 5.2 : 2.1) + slot.phase);
      const sc = slot.size * twinkle * (isEmber ? 0.58 : 0.44);

      if (isBossSector && isEmber) {
        if (i % 2 === 0) this._color.setRGB(2.40, 0.68, 0.16);
        else this._color.setRGB(2.05, 0.28, 0.18);
      } else if (isSpring && isEmber) {
        if (i % 2 === 0) this._color.setRGB(0.45, 2.25, 1.75);
        else this._color.setRGB(0.75, 2.45, 2.12);
      } else if (isVillage && isEmber) {
        // Warm hearth embers & gently bobbing golden twilight fireflies
        if (i % 2 === 0) this._color.setRGB(2.05, 1.32, 0.42);
        else this._color.setRGB(2.45, 2.22, 0.72);
      } else if (isDeep && isEmber) {
        this._color.setRGB(0.72, 1.55, 0.44);
      } else if (isEmber) {
        // Cool moonlight teal/silver motes in dungeon corridors
        this._color.setRGB(0.68, 1.18, 1.68);
      } else {
        this._color.setRGB(0.52, 0.56, 0.66);
      }

      this._vA.set(slot.x, slot.y, slot.z);
      this._euler.set(0, this.elapsed + slot.phase, this.elapsed * 0.5);
      this._qA.setFromEuler(this._euler);
      this._vB.setScalar(sc);
      this._mat4.compose(this._vA, this._qA, this._vB);
      this.particleMesh.setMatrixAt(i, this._mat4);
      this.particleMesh.setColorAt(i, this._color);
    }

    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  private readonly lightColorCache = new Map<string, number>();

  private resolveHexInt(colorHex: string): number {
    let cached = this.lightColorCache.get(colorHex);
    if (cached === undefined) {
      this._color.set(colorHex);
      cached = this._color.getHex();
      this.lightColorCache.set(colorHex, cached);
    }
    return cached;
  }

  private pushCandidate(
    count: number,
    x: number,
    y: number,
    height: number,
    colorHex: string,
    intensity: number,
    distance: number,
    flicker: number,
    priority: number,
    camFocus: THREE.Vector3
  ): number {
    if (count >= MAX_LIGHT_CANDIDATES) return count;
    const dx = x - camFocus.x;
    const dz = y - camFocus.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 38 && priority < 3.0) return count;

    const c = this.lightCandidates[count]!;
    c.x = x;
    c.y = y;
    c.height = height;
    c.colorHex = this.resolveHexInt(colorHex);
    c.intensity = intensity;
    c.distance = distance;
    c.flicker = flicker;
    c.priority = priority;
    // Lower score = higher priority / closer to camera
    c.score = d - priority * 3.5;
    return count + 1;
  }

  private updateDynamicLights(
    rt: RealtimeState,
    camFocus: THREE.Vector3,
    baseLights: LightRequest[],
    dt: number
  ): void {
    let count = 0;

    // 1. Base static/environment/town lights
    for (let i = 0; i < baseLights.length; i++) {
      const bl = baseLights[i];
      if (!bl) continue;
      count = this.pushCandidate(
        count,
        bl.x,
        bl.y,
        1.9,
        bl.color,
        bl.intensity,
        bl.distance,
        bl.flicker,
        bl.priority ?? 1.0,
        camFocus
      );
    }

    // 2. Active projectiles (fireball, flame_wave, arcane_bolt, poison_spit)
    let flameWaveLights = 0;
    for (let i = 0; i < rt.projectiles.length; i++) {
      const p = rt.projectiles[i];
      if (!p) continue;
      if (p.kind === 'fireball') {
        count = this.pushCandidate(count, p.x, p.y, 1.0, '#ff8028', 6.5, 9.0, 0.28, 3.2, camFocus);
      } else if (p.kind === 'flame_wave' && flameWaveLights < 2) {
        flameWaveLights++;
        count = this.pushCandidate(count, p.x, p.y, 0.7, '#ff8c30', 3.8, 6.8, 0.30, 2.0, camFocus);
      } else if (p.kind === 'arcane_bolt') {
        count = this.pushCandidate(count, p.x, p.y, 1.0, '#7cc0ff', 4.5, 7.5, 0.16, 2.2, camFocus);
      } else if (p.kind === 'poison_spit') {
        count = this.pushCandidate(count, p.x, p.y, 0.8, '#58e85e', 2.8, 5.5, 0.14, 1.2, camFocus);
      }
    }

    // 3. Ainshar golden beam telegraph
    for (let i = 0; i < rt.telegraphs.length; i++) {
      const tg = rt.telegraphs[i];
      if (tg && tg.shape === 'ainshar_beam') {
        count = this.pushCandidate(count, tg.x, tg.y, 2.8, '#ffd966', 10.5, 14.0, 0.18, 6.0, camFocus);
      }
    }

    // 4. Fire hazard pools (capped to nearest few so torches stay visible)
    let firePoolLights = 0;
    for (let i = 0; i < rt.pools.length; i++) {
      const pool = rt.pools[i];
      if (!pool) continue;
      if (pool.kind === 'fire' && firePoolLights < 3) {
        firePoolLights++;
        count = this.pushCandidate(count, pool.x, pool.y, 0.65, '#ff7822', 4.2, 7.2, 0.34, 1.6, camFocus);
      }
    }

    // 5. Transient event flash lights (parry, fireball burst, barrel, level up, boss phase)
    for (let i = 0; i < this.eventLights.length; i++) {
      const el = this.eventLights[i];
      if (!el || !el.active) continue;
      el.life -= dt;
      if (el.life <= 0) {
        el.active = false;
        continue;
      }
      const fade = el.life / el.maxLife;
      count = this.pushCandidate(
        count,
        el.x,
        el.y,
        1.45,
        el.color,
        el.intensity * fade,
        el.distance,
        el.flicker,
        el.priority,
        camFocus
      );
    }

    // Partial selection of top LIGHT_POOL_SIZE (10) lowest-score candidates (zero allocation!)
    for (let i = 0; i < count; i++) this._usedCandidate[i] = false;
    const pickCount = Math.min(LIGHT_POOL_SIZE, count);
    for (let s = 0; s < pickCount; s++) {
      let bestIdx = -1;
      let bestScore = Infinity;
      for (let i = 0; i < count; i++) {
        if (this._usedCandidate[i]) continue;
        const sc = this.lightCandidates[i]!.score;
        if (sc < bestScore) {
          bestScore = sc;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        this._usedCandidate[bestIdx] = true;
        this._selectedIdx[s] = bestIdx;
      } else {
        this._selectedIdx[s] = -1;
      }
    }
    for (let s = pickCount; s < LIGHT_POOL_SIZE; s++) {
      this._selectedIdx[s] = -1;
    }

    // First keep existing bound slots attached to matching spatial candidates for smooth continuity
    for (let b = 0; b < LIGHT_POOL_SIZE; b++) this._slotAssigned[b] = false;
    for (let s = 0; s < pickCount; s++) this._candClaimed[s] = false;

    for (let b = 0; b < LIGHT_POOL_SIZE; b++) {
      const bl = this.boundLights[b]!;
      if (!bl.active) continue;
      for (let s = 0; s < pickCount; s++) {
        if (this._candClaimed[s]) continue;
        const ci = this._selectedIdx[s]!;
        if (ci < 0) continue;
        const cand = this.lightCandidates[ci]!;
        const dx = cand.x - bl.targetX;
        const dz = cand.y - bl.targetY;
        if (dx * dx + dz * dz < 0.65 && cand.colorHex === bl.colorHex) {
          bl.targetX = cand.x;
          bl.targetY = cand.y;
          bl.targetHeight = cand.height;
          bl.targetIntensity = cand.intensity;
          bl.distance = cand.distance;
          bl.flicker = cand.flicker;
          this._slotAssigned[b] = true;
          this._candClaimed[s] = true;
          break;
        }
      }
    }

    // Assign remaining newly entered candidates to unassigned slots
    for (let s = 0; s < pickCount; s++) {
      if (this._candClaimed[s]) continue;
      const ci = this._selectedIdx[s]!;
      if (ci < 0) continue;
      const cand = this.lightCandidates[ci]!;
      let targetSlot = -1;
      for (let b = 0; b < LIGHT_POOL_SIZE; b++) {
        if (!this._slotAssigned[b]) {
          targetSlot = b;
          break;
        }
      }
      if (targetSlot < 0) break;
      const bl = this.boundLights[targetSlot]!;
      bl.active = true;
      bl.targetX = cand.x;
      bl.targetY = cand.y;
      bl.targetHeight = cand.height;
      bl.colorHex = cand.colorHex;
      bl.targetIntensity = cand.intensity;
      bl.currentIntensity = cand.intensity * 0.25;
      bl.distance = cand.distance;
      bl.flicker = cand.flicker;
      bl.light.color.setHex(cand.colorHex);
      bl.light.position.set(cand.x, cand.height, cand.y);
      this._slotAssigned[targetSlot] = true;
    }

    // Update Three.js lights with organic multi-harmonic flicker; turn unused lights to 0
    const lerpRate = Math.min(1, dt * 11.0);
    for (let b = 0; b < LIGHT_POOL_SIZE; b++) {
      const bl = this.boundLights[b]!;
      if (!this._slotAssigned[b]) {
        bl.active = false;
        bl.targetIntensity = 0;
        bl.currentIntensity = 0;
        bl.light.intensity = 0;
        continue;
      }
      bl.currentIntensity += (bl.targetIntensity - bl.currentIntensity) * lerpRate;
      const p = bl.phase;
      const flick =
        1 +
        bl.flicker *
          (0.55 * Math.sin(this.elapsed * 7.3 + p) +
            0.30 * Math.sin(this.elapsed * 13.7 + p * 1.7) +
            0.15 * Math.sin(this.elapsed * 23.1 + p * 0.6));
      bl.light.position.set(bl.targetX, bl.targetHeight, bl.targetY);
      bl.light.distance = bl.distance;
      bl.light.intensity = Math.max(0, bl.currentIntensity * flick);
    }
  }

  // -------------------------------------------------------------------------
  // Reset & Dispose
  // -------------------------------------------------------------------------

  reset(): void {
    this.elapsed = 0;
    this.prevPlayerDashTimer = 0;
    this.ambientSeedInit = false;
    this.mistSeedInit = false;
    this.decalCursor = 0;
    this.dustRingCursor = 0;
    this.burstCursor = BURST_PARTICLE_START;
    this.eventLightCursor = 0;
    this.seenSlamCursor = 0;
    this.seenSlamArcIds.fill('');

    for (let i = 0; i < this.decalMeshes.length; i++) this.decalMeshes[i]!.visible = false;
    for (let i = 0; i < this.dustRings.length; i++) {
      this.dustRings[i]!.active = false;
      this.dustRings[i]!.mesh.visible = false;
    }

    for (let i = 0; i < this.conePool.length; i++) this.conePool[i]!.visible = false;
    for (let i = 0; i < this.circlePool.length; i++) this.circlePool[i]!.visible = false;
    for (let i = 0; i < this.linePool.length; i++) this.linePool[i]!.visible = false;
    for (let i = 0; i < this.ringPool.length; i++) this.ringPool[i]!.visible = false;
    for (let i = 0; i < this.ainsharPool.length; i++) this.ainsharPool[i]!.group.visible = false;

    for (let i = 0; i < this.slashPool.length; i++) this.slashPool[i]!.visible = false;
    for (let i = 0; i < this.thrustPool.length; i++) this.thrustPool[i]!.visible = false;
    for (let i = 0; i < this.slamPool.length; i++) this.slamPool[i]!.group.visible = false;
    for (let i = 0; i < this.bitePool.length; i++) this.bitePool[i]!.group.visible = false;
    for (let i = 0; i < this.parryPool.length; i++) this.parryPool[i]!.group.visible = false;

    for (const key of Object.keys(this.projPools) as RtProjectileKind[]) {
      const list = this.projPools[key];
      for (let i = 0; i < list.length; i++) list[i]!.group.visible = false;
    }

    for (const key of Object.keys(this.hazardPools) as RtHazardPool['kind'][]) {
      const list = this.hazardPools[key];
      for (let i = 0; i < list.length; i++) list[i]!.group.visible = false;
    }

    this._mat4.makeScale(0, 0, 0);
    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      this.particles[i]!.active = false;
      this.particleMesh.setMatrixAt(i, this._mat4);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MIST_CAP; i++) {
      this.mistParamsData[i * 2] = 0;
      this.mistMesh.setMatrixAt(i, this._mat4);
    }
    this.mistMesh.instanceMatrix.needsUpdate = true;
    this.mistParamsAttr.needsUpdate = true;

    for (let i = 0; i < this.eventLights.length; i++) this.eventLights[i]!.active = false;
    for (let i = 0; i < this.boundLights.length; i++) {
      const bl = this.boundLights[i]!;
      bl.active = false;
      bl.currentIntensity = 0;
      bl.targetIntensity = 0;
      bl.light.intensity = 0;
    }
  }

  dispose(): void {
    this.reset();

    for (let i = 0; i < this.boundLights.length; i++) {
      this.boundLights[i]!.light.dispose();
    }

    for (let i = 0; i < this.ownedGeos.length; i++) {
      this.ownedGeos[i]!.dispose();
    }
    this.ownedGeos.length = 0;

    for (let i = 0; i < this.ownedMats.length; i++) {
      this.ownedMats[i]!.dispose();
    }
    this.ownedMats.length = 0;

    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i]!.dispose();
    }
    this.ownedTextures.length = 0;

    this.particleMesh.dispose();
    this.mistMesh.dispose();
    this.group.clear();
  }
}
