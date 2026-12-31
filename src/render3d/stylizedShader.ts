import * as THREE from 'three';

export interface StylizedMaterialOptions {
  /** Fresnel rim light color (helps characters & props pop off dark floors). */
  rimColor?: THREE.ColorRepresentation;
  /** Fresnel rim intensity (0 = disabled, ~0.35-0.55 for characters, ~0.12 for props). */
  rimStrength?: number;
  /** Fresnel exponent (higher = tighter silhouette rim). */
  rimPower?: number;
  /** Painterly cel/gouache light-band quantization strength (0..1, default 0.45). */
  painterlyBands?: number;
  /** Cool midnight-indigo shadow tint color in dark regions (Ravenswatch signature). */
  shadowTint?: THREE.ColorRepresentation;
  /** Strength of cool shadow tinting (0..1, default 0.30). */
  shadowTintStrength?: number;
  /** World-XZ macro color/value brush variation frequency (0 = off, e.g. 0.16 for environment). */
  macroScale?: number;
  /** World-XZ macro variation amplitude (default 0.13). */
  macroStrength?: number;
  /** Ground-contact Y cavity darkening height in world units (0 = off, e.g. 0.42 for walls/props). */
  groundAoHeight?: number;
  /** Ground-contact Y cavity darkening strength (0..1, default 0.28). */
  groundAoStrength?: number;
  /** Extra unique key suffix if caller already attaches custom onBeforeCompile logic. */
  cacheKeyTag?: string;
}

/**
 * Enhances a MeshStandardMaterial with Ravenswatch-inspired hand-painted dark-fantasy shading:
 * - Soft gouache light-ramp compression (eliminates CG plastic gradients)
 * - Cool indigo-teal shadow tinting (prevents muddy brown/grey blacks)
 * - Top-weighted Fresnel silhouette rim light (separates characters, enemies & props from dark floors)
 * - Optional world-space macro brush variation & ground-contact AO darkening
 *
 * 100% compatible with regular Mesh, SkinnedMesh, and InstancedMesh, and chains safely
 * onto any existing `material.onBeforeCompile` hook.
 */
export function applyStylizedMaterial<T extends THREE.MeshStandardMaterial>(
  material: T,
  opts: StylizedMaterialOptions = {}
): T {
  const rimCol = new THREE.Color(opts.rimColor ?? 0x8fb8eb);
  const rimStrength = opts.rimStrength ?? 0.16;
  const rimPower = opts.rimPower ?? 2.6;
  const painterlyBands = opts.painterlyBands ?? 0.44;
  const shadowCol = new THREE.Color(opts.shadowTint ?? 0x16223c);
  const shadowTintStrength = opts.shadowTintStrength ?? 0.30;
  const macroScale = opts.macroScale ?? 0.0;
  const macroStrength = opts.macroStrength ?? 0.13;
  const groundAoHeight = opts.groundAoHeight ?? 0.0;
  const groundAoStrength = opts.groundAoStrength ?? 0.26;

  const prevCompile = material.onBeforeCompile;
  const prevKeyFn = material.customProgramCacheKey?.bind(material);
  const tag = opts.cacheKeyTag ?? 'std';

  material.customProgramCacheKey = () => {
    const base = prevKeyFn ? prevKeyFn() : '';
    return `${base}|rw-sty-v1:${tag}:${macroScale > 0 ? 1 : 0}:${groundAoHeight > 0 ? 1 : 0}`;
  };

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }

    shader.uniforms.uRwRimColor = { value: rimCol };
    shader.uniforms.uRwRimParams = { value: new THREE.Vector3(rimStrength, rimPower, painterlyBands) };
    shader.uniforms.uRwShadowColor = { value: shadowCol };
    shader.uniforms.uRwEnvParams = {
      value: new THREE.Vector4(shadowTintStrength, macroScale, macroStrength, groundAoHeight),
    };
    shader.uniforms.uRwGroundAoStr = { value: groundAoStrength };

    // Inject world-space position varying (works for both standard & InstancedMesh)
    if (!shader.vertexShader.includes('vRwWorldPos')) {
      shader.vertexShader =
        'varying vec3 vRwWorldPos;\nvarying vec3 vRwWorldNormal;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 rwWp = vec4( transformed, 1.0 );
        vec3 rwWn = objectNormal;
        #ifdef USE_INSTANCING
          rwWp = instanceMatrix * rwWp;
          rwWn = mat3( instanceMatrix ) * rwWn;
        #endif
        rwWp = modelMatrix * rwWp;
        vRwWorldPos = rwWp.xyz;
        vRwWorldNormal = normalize( mat3( modelMatrix ) * rwWn );
        #include <project_vertex>`
      );
    }

    if (!shader.fragmentShader.includes('uRwRimColor')) {
      shader.fragmentShader =
        `uniform vec3 uRwRimColor;
        uniform vec3 uRwRimParams;
        uniform vec3 uRwShadowColor;
        uniform vec4 uRwEnvParams;
        uniform float uRwGroundAoStr;
        varying vec3 vRwWorldPos;
        varying vec3 vRwWorldNormal;

        float rwHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float rwNoise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = rwHash21(i);
          float b = rwHash21(i + vec2(1.0, 0.0));
          float c = rwHash21(i + vec2(0.0, 1.0));
          float d = rwHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        \n` + shader.fragmentShader;

      // Optional world-space painterly brush-wash modulation on diffuseColor
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (uRwEnvParams.y > 0.0001) {
          float m1 = rwNoise2(vRwWorldPos.xz * uRwEnvParams.y);
          float m2 = rwNoise2(vRwWorldPos.xz * (uRwEnvParams.y * 2.37) + vec2(17.3, 9.1));
          float macro = (m1 * 0.65 + m2 * 0.35) * 2.0 - 1.0;
          vec3 warmCool = mix(vec3(0.93, 0.97, 1.06), vec3(1.07, 1.01, 0.92), m1);
          diffuseColor.rgb *= warmCool * (1.0 + macro * uRwEnvParams.z);
        }`
      );

      // Stylized painterly light ramp + indigo shadow grade + Fresnel silhouette rim + ground AO
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 baseAlb = max(diffuseColor.rgb, vec3(0.025));
          float rawLum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
          float albLum = max(0.04, dot(baseAlb, vec3(0.299, 0.587, 0.114)));
          float shadeRatio = clamp(rawLum / (albLum * 1.45), 0.0, 1.6);

          // Soft 3-band gouache ramp (Ravenswatch illustrated contrast without harsh toon banding)
          float b1 = smoothstep(0.08, 0.34, shadeRatio);
          float b2 = smoothstep(0.36, 0.72, shadeRatio);
          float b3 = smoothstep(0.76, 1.22, shadeRatio);
          float steppedRatio = 0.16 + b1 * 0.34 + b2 * 0.36 + b3 * 0.36;
          float targetRatio = mix(shadeRatio, steppedRatio, uRwRimParams.z);
          if (rawLum > 0.0005) {
            outgoingLight *= mix(1.0, (targetRatio * albLum * 1.45) / rawLum, uRwRimParams.z * 0.68);
          }

          // Deep midnight-indigo cool shadow wash in low-lit areas
          float shadowMask = 1.0 - smoothstep(0.06, 0.52, shadeRatio);
          outgoingLight = mix(
            outgoingLight,
            outgoingLight * 0.78 + uRwShadowColor * baseAlb * 0.65,
            shadowMask * uRwEnvParams.x
          );

          // Top-weighted Fresnel silhouette rim light so characters & props never vanish into dark floors
          if (uRwRimParams.x > 0.001) {
            vec3 viewDir = normalize(vViewPosition);
            float ndv = clamp(dot(normal, viewDir), 0.0, 1.0);
            float fres = pow(1.0 - ndv, uRwRimParams.y);
            float upMask = clamp(vRwWorldNormal.y * 0.55 + 0.68, 0.18, 1.0);
            outgoingLight += uRwRimColor * fres * uRwRimParams.x * upMask * (0.42 + 0.58 * clamp(shadeRatio + 0.25, 0.0, 1.2));
          }

          // Subtle ground-contact cavity darkening near y = 0
          if (uRwEnvParams.w > 0.001) {
            float gAo = smoothstep(0.0, uRwEnvParams.w, max(0.0, vRwWorldPos.y));
            outgoingLight *= mix(1.0 - uRwGroundAoStr, 1.0, gAo);
          }
        }
        #include <opaque_fragment>`
      );
    }
  };

  material.needsUpdate = true;
  return material;
}

/** Preset tuned for Hero, Villagers, NPCs, and Enemies so silhouettes pop crisply like Ravenswatch miniatures. */
export function applyCharacterStylized<T extends THREE.MeshStandardMaterial>(
  material: T,
  rimColor: THREE.ColorRepresentation = 0x9ec5f8,
  rimStrength = 0.42
): T {
  return applyStylizedMaterial(material, {
    rimColor,
    rimStrength,
    rimPower: 2.35,
    painterlyBands: 0.54,
    shadowTint: 0x182442,
    shadowTintStrength: 0.34,
    groundAoHeight: 0.26,
    groundAoStrength: 0.22,
    cacheKeyTag: 'char',
  });
}

/** Preset tuned for architectural stonework, timber, props, stalls, and foliage. */
export function applyEnvironmentStylized<T extends THREE.MeshStandardMaterial>(
  material: T,
  opts: Partial<StylizedMaterialOptions> = {}
): T {
  return applyStylizedMaterial(material, {
    rimColor: 0x7ea4d4,
    rimStrength: 0.13,
    rimPower: 2.9,
    painterlyBands: 0.42,
    shadowTint: 0x131d34,
    shadowTintStrength: 0.32,
    macroScale: 0.14,
    macroStrength: 0.12,
    groundAoHeight: 0.48,
    groundAoStrength: 0.28,
    cacheKeyTag: 'env',
    ...opts,
  });
}
