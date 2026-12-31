import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyCharacterStylized, applyEnvironmentStylized } from './stylizedShader.ts';
import { disposeObject3D } from './types.ts';

export type GltfStylePreset = 'character' | 'environment' | 'none';

export interface LoadedGltfAsset {
  gltf: GLTF;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface GltfInstanceHandle {
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  play: (name: string, fadeSeconds?: number, loop?: boolean) => boolean;
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Reusable GLTF/GLB + Draco loader for Floor 1 sculpted hand-painted 3D assets.
 * Resolves paths under `import.meta.env.BASE_URL + 'assets/models/'`, caches parsed
 * GLTF prototypes, and optionally applies the project's stylized gouache & Fresnel rim shader
 * onto every MeshStandardMaterial inside loaded models.
 */
export class StylizedGltfBank {
  private readonly loader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly cache = new Map<string, Promise<LoadedGltfAsset>>();
  private readonly loaded = new Map<string, LoadedGltfAsset>();
  private disposed = false;

  constructor() {
    this.dracoLoader = new DRACOLoader();
    const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';
    this.dracoLoader.setDecoderPath(`${base}assets/draco/`);

    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(this.dracoLoader);
  }

  public resolveModelUrl(fileName: string): string {
    const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';
    const clean = fileName.replace(/^\/+/, '');
    return clean.startsWith('http://') || clean.startsWith('https://')
      ? clean
      : `${base}assets/models/${clean}`;
  }

  public load(fileName: string): Promise<LoadedGltfAsset> {
    if (this.disposed) {
      return Promise.reject(new Error('StylizedGltfBank has been disposed'));
    }
    const existing = this.cache.get(fileName);
    if (existing) return existing;

    const url = this.resolveModelUrl(fileName);
    const promise = new Promise<LoadedGltfAsset>((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => {
          const asset: LoadedGltfAsset = {
            gltf,
            scene: gltf.scene,
            animations: gltf.animations ?? [],
          };
          this.loaded.set(fileName, asset);
          resolve(asset);
        },
        undefined,
        (err) => {
          this.cache.delete(fileName);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      );
    });
    this.cache.set(fileName, promise);
    return promise;
  }

  public async spawnInstance(
    fileName: string,
    opts: {
      style?: GltfStylePreset;
      rimColor?: THREE.ColorRepresentation;
      rimStrength?: number;
      scale?: number;
      castShadow?: boolean;
      receiveShadow?: boolean;
    } = {}
  ): Promise<GltfInstanceHandle> {
    const asset = await this.load(fileName);
    const clone = asset.scene.clone(true);
    const root = new THREE.Group();
    root.name = `glb_${fileName}`;
    root.add(clone);

    if (opts.scale !== undefined) {
      root.scale.setScalar(opts.scale);
    }

    const style = opts.style ?? 'character';
    const clonedMats = new Set<THREE.Material>();

    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = opts.receiveShadow ?? true;

      if (style === 'none' || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m;
        const mClone = m.clone();
        clonedMats.add(mClone);
        if (style === 'character') {
          applyCharacterStylized(mClone, opts.rimColor ?? 0xb8d4ff, opts.rimStrength ?? 0.44);
        } else {
          applyEnvironmentStylized(mClone, {
            ...(opts.rimColor !== undefined ? { rimColor: opts.rimColor } : {}),
            ...(opts.rimStrength !== undefined ? { rimStrength: opts.rimStrength } : {}),
          });
        }
        return mClone;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0]!;
    });

    const mixer = asset.animations.length > 0 ? new THREE.AnimationMixer(clone) : null;
    const actions = new Map<string, THREE.AnimationAction>();
    if (mixer) {
      for (const clip of asset.animations) {
        actions.set(clip.name, mixer.clipAction(clip));
      }
    }

    let activeAction: THREE.AnimationAction | null = null;
    const play = (name: string, fadeSeconds = 0.14, loop = true): boolean => {
      const next = actions.get(name);
      if (!next) return false;
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      next.clampWhenFinished = !loop;
      if (activeAction === next) return true;
      next.reset();
      if (activeAction) {
        activeAction.crossFadeTo(next, fadeSeconds, true);
      }
      next.play();
      activeAction = next;
      return true;
    };

    const update = (dt: number): void => {
      if (mixer && dt > 0) mixer.update(dt);
    };

    const dispose = (): void => {
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(clone);
      }
      for (const m of clonedMats) m.dispose();
      clonedMats.clear();
    };

    return { root, mixer, actions, play, update, dispose };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const asset of this.loaded.values()) {
      disposeObject3D(asset.scene);
    }
    this.loaded.clear();
    this.cache.clear();
    this.dracoLoader.dispose();
  }
}
