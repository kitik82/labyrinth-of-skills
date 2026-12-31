import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { RealtimeState, RtEvent } from '../core/realtime/types.ts';
import type { GameState } from '../core/types/index.ts';
import { Enemies3D } from './enemies3d.ts';
import { Environment3D } from './environment.ts';
import { StylizedGltfBank } from './gltfLoader.ts';
import { HeroRig3D } from './heroRig3d.ts';
import { HudOverlay2D } from './hudOverlay2d.ts';
import { Npcs3D } from './npcs3d.ts';
import { PBRTextureBank } from './textures.ts';
import {
  createStylizedComposerTarget,
  RavenswatchInkPass,
  syncComposerDepthTextures,
} from './stylizedPost.ts';
import { Town3D } from './town3d.ts';
import { getSectorMood, type IRtRenderer, type SectorMood } from './types.ts';
import { type LightRequest, Vfx3D } from './vfx3d.ts';

const SHADOW_MAP_SIZE = 2048;
const SHADOW_HALF_EXTENT = 22;
const SHADOW_TEXEL_SIZE = (SHADOW_HALF_EXTENT * 2) / SHADOW_MAP_SIZE;

const BASE_CAM_OFFSET_X = -1.15;
const BASE_CAM_OFFSET_Y = 14.8;
const BASE_CAM_OFFSET_Z = 12.6;
const CAM_FOV = 31;
const CAM_NEAR = 0.8;
const CAM_FAR = 110;

export interface ThreeRealtimeRendererOptions {
  onContextLost?: (lost: boolean) => void;
}

/**
 * Full WebGL2 / Three.js real-time 3D renderer for Floor 1 ("Лабиринт Навыков").
 * Renders the PBR 3D scene with ACESFilmic tone mapping, texel-snapped PCFSoft shadows,
 * selective UnrealBloomPass, smooth sector moods, and projects crisp Cyrillic UI onto
 * the transparent 2D overlay canvas above it.
 */
export class ThreeRealtimeRenderer implements IRtRenderer {
  private readonly webglCanvas: HTMLCanvasElement;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly overlayCtx: CanvasRenderingContext2D | null;
  private readonly onContextLost?: (lost: boolean) => void;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composerTarget: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly inkPass: RavenswatchInkPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly fog: THREE.FogExp2;
  private readonly bgColor: THREE.Color;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly ambientLight: THREE.AmbientLight;

  private readonly textures: PBRTextureBank;
  private readonly gltfBank: StylizedGltfBank;
  private readonly env: Environment3D;
  private readonly town: Town3D;
  private readonly hero: HeroRig3D;
  private readonly enemies: Enemies3D;
  private readonly npcs: Npcs3D;
  private readonly vfx: Vfx3D;
  private readonly overlay: HudOverlay2D;

  // Base light request list rebuilt only when env/town light counts change or reset
  private readonly baseLights: LightRequest[] = [];
  private lastEnvLightCount = -1;
  private lastFloorBuilt = -1;

  // Camera & viewport state
  private viewW = 1;
  private viewH = 1;
  private currentDpr = 1;
  private focusX = 10.5;
  private focusZ = 65.5;
  private lookAheadX = 0;
  private lookAheadZ = 0;
  private camInitialized = false;
  private lastAimWorldX = 10.5;
  private lastAimWorldZ = 65.5;
  private contextLost = false;
  private disposed = false;

  // Smoothed sector mood state
  private currentSector = '';
  private targetMood: SectorMood;
  private readonly keyColorCur = new THREE.Color();
  private readonly keyColorTgt = new THREE.Color();
  private readonly hemiSkyCur = new THREE.Color();
  private readonly hemiSkyTgt = new THREE.Color();
  private readonly hemiGndCur = new THREE.Color();
  private readonly hemiGndTgt = new THREE.Color();
  private readonly ambColorCur = new THREE.Color();
  private readonly ambColorTgt = new THREE.Color();
  private readonly fogColorCur = new THREE.Color();
  private readonly fogColorTgt = new THREE.Color();
  private readonly bgColorTgt = new THREE.Color();
  private readonly keyDirCur = new THREE.Vector3(-12, 22, 13);
  private readonly keyDirTgt = new THREE.Vector3(-12, 22, 13);
  private moodExposure = 1.16;
  private moodBloom = 0.30;
  private moodFogDensity = 0.0155;

  // Zero-allocation scratch objects
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly scratchHit = new THREE.Vector3();
  private readonly scratchProj = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchFocus = new THREE.Vector3();
  private readonly scratchKeyDirNorm = new THREE.Vector3();
  private readonly scratchKeyRight = new THREE.Vector3();
  private readonly scratchKeyUp = new THREE.Vector3();
  private readonly scratchUpRef = new THREE.Vector3(0, 1, 0);

  // Event listeners stored for clean dispose()
  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.onContextLost?.(true);
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.viewW = -1;
    this.viewH = -1;
    this.syncViewportSize();
    this.onContextLost?.(false);
  };

  constructor(
    webglCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    initialCore: GameState,
    options?: ThreeRealtimeRendererOptions
  ) {
    this.webglCanvas = webglCanvas;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas.getContext('2d');
    this.onContextLost = options?.onContextLost;

    THREE.ColorManagement.enabled = true;

    this.renderer = new THREE.WebGLRenderer({
      canvas: webglCanvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;

    webglCanvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    webglCanvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();
    this.targetMood = getSectorMood(initialCore.currentSector);
    this.currentSector = initialCore.currentSector;
    this.keyColorCur.set(this.targetMood.keyColor);
    this.keyColorTgt.copy(this.keyColorCur);
    this.hemiSkyCur.set(this.targetMood.hemiSky);
    this.hemiSkyTgt.copy(this.hemiSkyCur);
    this.hemiGndCur.set(this.targetMood.hemiGround);
    this.hemiGndTgt.copy(this.hemiGndCur);
    this.ambColorCur.set(this.targetMood.ambientColor);
    this.ambColorTgt.copy(this.ambColorCur);
    this.fogColorCur.set(this.targetMood.fogColor);
    this.fogColorTgt.copy(this.fogColorCur);
    this.bgColor = new THREE.Color(this.targetMood.bgColor);
    this.bgColorTgt.copy(this.bgColor);
    this.keyDirCur.set(this.targetMood.keyDir[0], this.targetMood.keyDir[1], this.targetMood.keyDir[2]);
    this.keyDirTgt.copy(this.keyDirCur);
    this.moodExposure = this.targetMood.exposure;
    this.moodBloom = this.targetMood.bloomStrength;
    this.moodFogDensity = this.targetMood.fogDensity;

    this.fog = new THREE.FogExp2(this.fogColorCur.getHex(), this.moodFogDensity);
    this.scene.fog = this.fog;
    this.scene.background = this.bgColor;

    this.camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, CAM_NEAR, CAM_FAR);

    // Core lighting rig (key directional with texel-snapped PCFSoft shadows + hemisphere + subtle ambient fill)
    this.keyLight = new THREE.DirectionalLight(this.keyColorCur, this.targetMood.keyIntensity);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 72;
    this.keyLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
    this.keyLight.shadow.camera.right = SHADOW_HALF_EXTENT;
    this.keyLight.shadow.camera.top = SHADOW_HALF_EXTENT;
    this.keyLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.032;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.hemiLight = new THREE.HemisphereLight(
      this.hemiSkyCur,
      this.hemiGndCur,
      this.targetMood.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(this.ambColorCur, this.targetMood.ambientIntensity);
    this.scene.add(this.ambientLight);

    // Build all 3D subsystems
    this.textures = new PBRTextureBank();
    this.gltfBank = new StylizedGltfBank();
    this.env = new Environment3D(initialCore, this.textures);
    this.town = new Town3D(this.textures, this.gltfBank);
    this.hero = new HeroRig3D(this.textures, this.gltfBank);
    this.enemies = new Enemies3D(this.textures, this.gltfBank);
    this.npcs = new Npcs3D(this.textures);
    this.vfx = new Vfx3D(this.textures);
    this.overlay = new HudOverlay2D();

    this.scene.add(this.env.group);
    this.scene.add(this.town.group);
    this.scene.add(this.hero.group);
    this.scene.add(this.enemies.group);
    this.scene.add(this.npcs.group);
    this.scene.add(this.vfx.group);

    this.lastFloorBuilt = initialCore.floor;
    this.rebuildBaseLights();

    // Post-processing pipeline: RenderPass (with DepthTexture) -> RavenswatchInkPass (ink outlines + SSAO) -> soft HDR UnrealBloomPass -> OutputPass (ACESFilmic)
    this.composerTarget = createStylizedComposerTarget(1280, 720);
    this.composer = new EffectComposer(this.renderer, this.composerTarget);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.inkPass = new RavenswatchInkPass(
      this.composerTarget.depthTexture,
      CAM_NEAR,
      CAM_FAR
    );
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1280, 720),
      this.moodBloom,
      0.42,
      0.90
    );
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.inkPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.syncViewportSize();
    this.focusX = initialCore.player.x + 0.5;
    this.focusZ = initialCore.player.y + 0.5;
    this.lastAimWorldX = this.focusX;
    this.lastAimWorldZ = this.focusZ;
    this.applyCameraImmediate();
  }

  private rebuildBaseLights(): void {
    this.baseLights.length = 0;
    const envLights = this.env.dynamicLights;
    for (let i = 0; i < envLights.length; i++) {
      const l = envLights[i]!;
      this.baseLights.push({
        x: l.x,
        y: l.y,
        color: l.color,
        intensity: l.intensity,
        distance: l.distance,
        flicker: l.flicker,
        priority: l.kind === 'boss' || l.kind === 'spring' || l.kind === 'forge' ? 1.5 : 0.5,
      });
    }
    const townLights = this.town.townLights;
    for (let i = 0; i < townLights.length; i++) {
      const l = townLights[i]!;
      this.baseLights.push({
        x: l.x,
        y: l.y,
        color: l.color,
        intensity: l.intensity,
        distance: l.distance,
        flicker: l.flicker,
        priority: 0.35,
      });
    }
    this.lastEnvLightCount = envLights.length;
  }

  private syncViewportSize(): void {
    const w = Math.max(1, Math.floor(this.webglCanvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.floor(this.webglCanvas.clientHeight || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (w === this.viewW && h === this.viewH && dpr === this.currentDpr) {
      return;
    }

    this.viewW = w;
    this.viewH = h;
    this.currentDpr = dpr;

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    syncComposerDepthTextures(this.composer);

    const ow = Math.round(w * dpr);
    const oh = Math.round(h * dpr);
    if (this.overlayCanvas.width !== ow || this.overlayCanvas.height !== oh) {
      this.overlayCanvas.width = ow;
      this.overlayCanvas.height = oh;
    }
  }

  private applyCameraImmediate(): void {
    const scale = this.viewW < 1100 ? 1.18 : 1.0;
    this.camera.position.set(
      this.focusX + BASE_CAM_OFFSET_X * scale,
      BASE_CAM_OFFSET_Y * scale,
      this.focusZ + BASE_CAM_OFFSET_Z * scale
    );
    this.camera.lookAt(this.focusX, 0.45, this.focusZ);
    this.camera.updateMatrixWorld(true);
  }

  private setMoodTarget(sector: string): void {
    this.currentSector = sector;
    const m = getSectorMood(sector);
    this.targetMood = m;
    this.keyColorTgt.set(m.keyColor);
    this.hemiSkyTgt.set(m.hemiSky);
    this.hemiGndTgt.set(m.hemiGround);
    this.ambColorTgt.set(m.ambientColor);
    this.fogColorTgt.set(m.fogColor);
    this.bgColorTgt.set(m.bgColor);
    this.keyDirTgt.set(m.keyDir[0], m.keyDir[1], m.keyDir[2]);
  }

  private updateMood(dt: number): void {
    const k = 1 - Math.exp(-dt * 3.8);
    this.keyColorCur.lerp(this.keyColorTgt, k);
    this.hemiSkyCur.lerp(this.hemiSkyTgt, k);
    this.hemiGndCur.lerp(this.hemiGndTgt, k);
    this.ambColorCur.lerp(this.ambColorTgt, k);
    this.fogColorCur.lerp(this.fogColorTgt, k);
    this.bgColor.lerp(this.bgColorTgt, k);
    this.keyDirCur.lerp(this.keyDirTgt, k);

    this.moodExposure += (this.targetMood.exposure - this.moodExposure) * k;
    this.moodBloom += (this.targetMood.bloomStrength - this.moodBloom) * k;
    this.moodFogDensity += (this.targetMood.fogDensity - this.moodFogDensity) * k;

    this.keyLight.color.copy(this.keyColorCur);
    this.keyLight.intensity += (this.targetMood.keyIntensity - this.keyLight.intensity) * k;
    this.hemiLight.color.copy(this.hemiSkyCur);
    this.hemiLight.groundColor.copy(this.hemiGndCur);
    this.hemiLight.intensity += (this.targetMood.hemiIntensity - this.hemiLight.intensity) * k;
    this.ambientLight.color.copy(this.ambColorCur);
    this.ambientLight.intensity += (this.targetMood.ambientIntensity - this.ambientLight.intensity) * k;

    this.fog.color.copy(this.fogColorCur);
    this.fog.density = this.moodFogDensity;
    this.renderer.toneMappingExposure = this.moodExposure;
    this.bloomPass.strength = this.moodBloom;
  }

  /**
   * Keeps the DirectionalLight shadow frustum texel-snapped relative to light space
   * so shadows remain razor steady without shimmering as the camera pans.
   */
  private updateKeyLightTexelSnapped(): void {
    this.scratchKeyDirNorm.copy(this.keyDirCur).normalize();
    this.scratchKeyRight.crossVectors(this.scratchUpRef, this.scratchKeyDirNorm);
    if (this.scratchKeyRight.lengthSq() < 1e-6) {
      this.scratchKeyRight.set(1, 0, 0);
    } else {
      this.scratchKeyRight.normalize();
    }
    this.scratchKeyUp.crossVectors(this.scratchKeyDirNorm, this.scratchKeyRight).normalize();

    const rawU = this.focusX * this.scratchKeyRight.x + this.focusZ * this.scratchKeyRight.z;
    const rawV = this.focusX * this.scratchKeyUp.x + this.focusZ * this.scratchKeyUp.z;
    const rawD = this.focusX * this.scratchKeyDirNorm.x + this.focusZ * this.scratchKeyDirNorm.z;

    const snapU = Math.floor(rawU / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const snapV = Math.floor(rawV / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;

    const tx =
      this.scratchKeyRight.x * snapU +
      this.scratchKeyUp.x * snapV +
      this.scratchKeyDirNorm.x * rawD;
    const ty =
      this.scratchKeyRight.y * snapU +
      this.scratchKeyUp.y * snapV +
      this.scratchKeyDirNorm.y * rawD;
    const tz =
      this.scratchKeyRight.z * snapU +
      this.scratchKeyUp.z * snapV +
      this.scratchKeyDirNorm.z * rawD;

    this.keyLight.target.position.set(tx, ty, tz);
    this.keyLight.position.set(
      tx + this.scratchKeyDirNorm.x * 32,
      ty + this.scratchKeyDirNorm.y * 32,
      tz + this.scratchKeyDirNorm.z * 32
    );
    this.keyLight.target.updateMatrixWorld();
  }

  public reset(): void {
    this.camInitialized = false;
    this.lookAheadX = 0;
    this.lookAheadZ = 0;
    this.lastEnvLightCount = -1;
    this.lastFloorBuilt = -1;
    this.town.reset();
    this.hero.reset();
    this.enemies.reset();
    this.npcs.reset();
    this.vfx.reset();
    this.overlay.reset();
  }

  public consumeEvents(events: RtEvent[], rt?: RealtimeState): void {
    if (this.disposed || events.length === 0) return;
    if (rt) {
      this.vfx.consumeEvents(events, rt);
    } else if (this.lastRtRef) {
      this.vfx.consumeEvents(events, this.lastRtRef);
    }
  }

  private lastRtRef: RealtimeState | null = null;

  public screenToWorld(sx: number, sy: number): { x: number; y: number } {
    if (this.viewW <= 0 || this.viewH <= 0) {
      return { x: this.lastAimWorldX, y: this.lastAimWorldZ };
    }
    this.ndc.set((sx / this.viewW) * 2 - 1, -(sy / this.viewH) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.scratchHit);
    if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) {
      this.lastAimWorldX = hit.x;
      this.lastAimWorldZ = hit.z;
      return { x: hit.x, y: hit.z };
    }
    return { x: this.lastAimWorldX, y: this.lastAimWorldZ };
  }

  public worldToScreen(wx: number, wy: number, height = 0): { x: number; y: number } {
    this.scratchProj.set(wx, height, wy).project(this.camera);
    if (this.scratchProj.z < -1 || this.scratchProj.z > 1) {
      return { x: -9999, y: -9999 };
    }
    return {
      x: (this.scratchProj.x * 0.5 + 0.5) * this.viewW,
      y: (-this.scratchProj.y * 0.5 + 0.5) * this.viewH,
    };
  }

  private readonly boundWorldToScreen = (wx: number, wy: number, h = 0): { x: number; y: number } =>
    this.worldToScreen(wx, wy, h);

  public render(rt: RealtimeState, aimScreenX: number, aimScreenY: number, dt: number): void {
    if (this.disposed) return;
    this.lastRtRef = rt;
    this.syncViewportSize();

    const safeDt = Math.min(0.05, Math.max(0, dt));

    // Sync full rebuild if floor changed or reset() ran
    if (rt.core.floor !== this.lastFloorBuilt) {
      this.lastFloorBuilt = rt.core.floor;
      this.env.reset(rt.core);
      this.rebuildBaseLights();
    } else if (this.env.dynamicLights.length !== this.lastEnvLightCount) {
      this.rebuildBaseLights();
    }

    // Snap camera immediately on first frame / run restart
    if (!this.camInitialized) {
      this.camInitialized = true;
      this.focusX = rt.player.x;
      this.focusZ = rt.player.y;
      this.lookAheadX = 0;
      this.lookAheadZ = 0;
      this.setMoodTarget(rt.core.currentSector);
      this.applyCameraImmediate();
    }

    // Smooth sector mood transition
    if (rt.core.currentSector !== this.currentSector) {
      this.setMoodTarget(rt.core.currentSector);
    }
    this.updateMood(safeDt);

    // Cursor look-ahead (+/- 0.85 tiles) gently damped
    const aimWorld = this.screenToWorld(aimScreenX, aimScreenY);
    const dxAim = aimWorld.x - rt.player.x;
    const dzAim = aimWorld.y - rt.player.y;
    const aimDist = Math.hypot(dxAim, dzAim);
    const lookMag = Math.min(0.85, aimDist * 0.22);
    const tgtLookX = aimDist > 0.05 ? (dxAim / aimDist) * lookMag : 0;
    const tgtLookZ = aimDist > 0.05 ? (dzAim / aimDist) * lookMag : 0;
    const lk = 1 - Math.exp(-safeDt * 6.5);
    this.lookAheadX += (tgtLookX - this.lookAheadX) * lk;
    this.lookAheadZ += (tgtLookZ - this.lookAheadZ) * lk;

    // Damped hero camera follow
    const targetX = rt.player.x + this.lookAheadX;
    const targetZ = rt.player.y + this.lookAheadZ;
    const fk = 1 - Math.exp(-safeDt * 10.5);
    this.focusX += (targetX - this.focusX) * fk;
    this.focusZ += (targetZ - this.focusZ) * fk;

    // Directional shake from combat juice
    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    if (rt.shakeTime > 0 && rt.shakeIntensity > 0) {
      const mag = Math.min(0.45, rt.shakeIntensity * 0.028) * Math.min(1, rt.shakeTime * 5.0);
      const t = rt.elapsed * 58;
      shakeX = Math.sin(t * 1.37) * mag;
      shakeY = Math.cos(t * 1.91) * mag * 0.55;
      shakeZ = Math.sin(t * 2.13 + 1.1) * mag;
    }

    const scale = this.viewW < 1100 ? 1.18 : 1.0;
    this.scratchCamPos.set(
      this.focusX + BASE_CAM_OFFSET_X * scale + shakeX,
      BASE_CAM_OFFSET_Y * scale + shakeY,
      this.focusZ + BASE_CAM_OFFSET_Z * scale + shakeZ
    );
    this.camera.position.copy(this.scratchCamPos);
    this.camera.lookAt(this.focusX + shakeX * 0.4, 0.45 + shakeY * 0.3, this.focusZ + shakeZ * 0.4);
    this.camera.updateMatrixWorld();

    this.updateKeyLightTexelSnapped();

    // Update all 3D subsystems
    this.scratchFocus.set(this.focusX, 0.4, this.focusZ);
    this.env.update(rt, this.scratchCamPos, safeDt);
    this.town.update(rt.core, rt.player.x, rt.player.y, this.scratchCamPos, safeDt);
    this.hero.update(rt, safeDt);
    this.enemies.update(rt, safeDt);
    this.npcs.update(rt, safeDt);
    this.vfx.update(rt, this.scratchFocus, this.baseLights, safeDt);

    if (!this.contextLost) {
      this.renderer.info.reset();
      this.composer.render();
    }

    // Crisp 2D projection overlay strictly above the WebGL canvas
    if (this.overlayCtx) {
      this.overlayCtx.setTransform(this.currentDpr, 0, 0, this.currentDpr, 0, 0);
      this.overlay.render(
        this.overlayCtx,
        this.viewW,
        this.viewH,
        rt,
        this.boundWorldToScreen,
        aimScreenX,
        aimScreenY,
        safeDt
      );
    }
  }

  public getStats(): {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    baseLights: number;
    contextLost: boolean;
  } {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      baseLights: this.baseLights.length,
      contextLost: this.contextLost,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.webglCanvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.webglCanvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.env.dispose();
    this.town.dispose();
    this.hero.dispose();
    this.enemies.dispose();
    this.npcs.dispose();
    this.vfx.dispose();
    this.textures.dispose();
    this.gltfBank.dispose();
    this.overlay.reset();
    this.keyLight.dispose();
    this.lastRtRef = null;

    this.inkPass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.renderPass.dispose();
    this.composer.renderTarget1.depthTexture?.dispose();
    this.composer.renderTarget2.depthTexture?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
