import * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

function makeDepthTexture(width: number, height: number): THREE.DepthTexture {
  const depthTexture = new THREE.DepthTexture(width, height);
  depthTexture.format = THREE.DepthFormat;
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;
  return depthTexture;
}

/**
 * Creates an HDR WebGLRenderTarget equipped with a hardware DepthTexture so
 * RavenswatchInkPass can perform screen-space comic ink outlines and contact AO
 * at zero extra geometry pass cost.
 */
export function createStylizedComposerTarget(width: number, height: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: makeDepthTexture(width, height),
  });
  return target;
}

/**
 * Keeps EffectComposer's ping-pong DepthTextures sized identically to their color FBOs
 * (Three.js WebGLRenderTarget.setSize does not resize attached DepthTexture dimensions).
 */
export function syncComposerDepthTextures(composer: EffectComposer): void {
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
    const dt = rt.depthTexture;
    if (!dt || dt.image.width !== rt.width || dt.image.height !== rt.height) {
      dt?.dispose();
      rt.dispose();
      rt.depthTexture = makeDepthTexture(rt.width, rt.height);
    }
  }
}

const INK_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const INK_FRAG = /* glsl */ `
  #include <packing>

  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform vec2 uTexelSize;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uInkStrength;
  uniform float uAoStrength;
  uniform vec3 uInkColor;
  varying vec2 vUv;

  float readLinearZ(vec2 uv) {
    float fragCoordZ = texture2D(tDepth, clamp(uv, vec2(0.0005), vec2(0.9995))).x;
    float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
    return -viewZ; // positive distance from camera in world meters
  }

  float getLuma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec4 baseSample = texture2D(tDiffuse, vUv);
    vec3 col = baseSample.rgb;

    float zC = readLinearZ(vUv);
    // Sky / background clear guard (use branchless mask so D3D11 sees uniform loop/derivatives)
    float skyMask = 1.0 - step(uCameraFar * 0.96, zC);

    // -----------------------------------------------------------------------
    // 1. Grazing-safe Graphic-Novel Silhouette & Crease Ink Outlines
    //    Second-order depth discontinuity vanishes on flat angled ground planes
    //    (zero false grid lines on floor!) while outlining silhouettes, roofs,
    //    boulders, arches, weapons, rats, villagers, and hero crisply.
    // -----------------------------------------------------------------------
    vec2 stepUv = uTexelSize * 1.18;
    float zN = readLinearZ(vUv + vec2(0.0, stepUv.y));
    float zS = readLinearZ(vUv - vec2(0.0, stepUv.y));
    float zE = readLinearZ(vUv + vec2(stepUv.x, 0.0));
    float zW = readLinearZ(vUv - vec2(stepUv.x, 0.0));

    float zNE = readLinearZ(vUv + vec2(stepUv.x, stepUv.y));
    float zNW = readLinearZ(vUv + vec2(-stepUv.x, stepUv.y));
    float zSE = readLinearZ(vUv + vec2(stepUv.x, -stepUv.y));
    float zSW = readLinearZ(vUv + vec2(-stepUv.x, -stepUv.y));

    // Local plane slope compensation so isometric floors have 0 outline noise
    float slopeX = min(abs(zE - zC), abs(zC - zW));
    float slopeY = min(abs(zN - zC), abs(zC - zS));
    float planeSlope = max(slopeX, slopeY);

    // Second-order depth laplacian + foreground silhouette jump (draw ink on the nearer object edge!)
    float lapOrtho = abs((zN + zS - 2.0 * zC)) + abs((zE + zW - 2.0 * zC));
    float lapDiag = (abs(zNE + zSW - 2.0 * zC) + abs(zNW + zSE - 2.0 * zC)) * 0.65;
    float fgSil = max(
      max(zN - zC, zS - zC),
      max(max(zE - zC, zW - zC), max(zNE - zC, zNW - zC))
    ) - planeSlope * 1.65;

    float normScale = 1.0 / max(1.0, zC * 0.085);
    float silEdge = smoothstep(0.16, 0.52, max(0.0, fgSil) * normScale * 1.85);
    float creaseEdge = smoothstep(0.24, 0.78, (lapOrtho + lapDiag - planeSlope * 1.4) * normScale * 0.85) * 0.58;

    // Subtle painted color-crease ink on elevated objects (suppressed on bright HDR VFX/flames)
    float lumaC = getLuma(col);
    float hdrSuppress = 1.0 - smoothstep(0.85, 1.45, lumaC);
    float distFade = 1.0 - smoothstep(24.0, 56.0, zC);
    float inkMask = clamp(max(silEdge, creaseEdge) * hdrSuppress * distFade * uInkStrength * skyMask, 0.0, 0.90);

    // -----------------------------------------------------------------------
    // 2. 8-Tap Spiral Screen-Space Contact & Cavity Ambient Occlusion
    //    Anchors wall footings, boulders, furniture, and character boots
    //    with deep inky dark-fantasy contact shadows (zero distant halos).
    // -----------------------------------------------------------------------
    float aoAccum = 0.0;
    float radiusScale = clamp(15.0 / max(4.0, zC), 0.55, 2.2);
    vec2 k0 = vec2(1.0, 0.0) * 1.80;
    vec2 k1 = vec2(-0.7374, 0.6755) * 3.25;
    vec2 k2 = vec2(0.0874, -0.9962) * 4.70;
    vec2 k3 = vec2(0.6085, 0.7936) * 6.15;
    vec2 k4 = vec2(-0.9847, -0.1742) * 7.60;
    vec2 k5 = vec2(0.8437, -0.5369) * 9.05;
    vec2 k6 = vec2(-0.2597, 0.9657) * 10.50;
    vec2 k7 = vec2(-0.4611, -0.8873) * 11.95;

    float d0 = zC - readLinearZ(vUv + k0 * uTexelSize * radiusScale);
    float d1 = zC - readLinearZ(vUv + k1 * uTexelSize * radiusScale);
    float d2 = zC - readLinearZ(vUv + k2 * uTexelSize * radiusScale);
    float d3 = zC - readLinearZ(vUv + k3 * uTexelSize * radiusScale);
    float d4 = zC - readLinearZ(vUv + k4 * uTexelSize * radiusScale);
    float d5 = zC - readLinearZ(vUv + k5 * uTexelSize * radiusScale);
    float d6 = zC - readLinearZ(vUv + k6 * uTexelSize * radiusScale);
    float d7 = zC - readLinearZ(vUv + k7 * uTexelSize * radiusScale);

    float e0 = planeSlope * 1.20;
    float e1 = planeSlope * 1.85;
    float e2 = planeSlope * 2.50;
    float e3 = planeSlope * 3.15;
    float e4 = planeSlope * 3.80;
    float e5 = planeSlope * 4.45;
    float e6 = planeSlope * 5.10;
    float e7 = planeSlope * 5.75;

    aoAccum += smoothstep(0.035 + e0, 0.24 + e0, d0) * (1.0 - smoothstep(0.55, 1.35, abs(d0)));
    aoAccum += smoothstep(0.035 + e1, 0.24 + e1, d1) * (1.0 - smoothstep(0.55, 1.35, abs(d1)));
    aoAccum += smoothstep(0.035 + e2, 0.24 + e2, d2) * (1.0 - smoothstep(0.55, 1.35, abs(d2)));
    aoAccum += smoothstep(0.035 + e3, 0.24 + e3, d3) * (1.0 - smoothstep(0.55, 1.35, abs(d3)));
    aoAccum += smoothstep(0.035 + e4, 0.24 + e4, d4) * (1.0 - smoothstep(0.55, 1.35, abs(d4)));
    aoAccum += smoothstep(0.035 + e5, 0.24 + e5, d5) * (1.0 - smoothstep(0.55, 1.35, abs(d5)));
    aoAccum += smoothstep(0.035 + e6, 0.24 + e6, d6) * (1.0 - smoothstep(0.55, 1.35, abs(d6)));
    aoAccum += smoothstep(0.035 + e7, 0.24 + e7, d7) * (1.0 - smoothstep(0.55, 1.35, abs(d7)));

    float ao = clamp((aoAccum / 8.0) * uAoStrength * hdrSuppress * skyMask, 0.0, 0.58);

    // Apply contact AO with cool midnight-indigo cavity tint
    vec3 aoTint = vec3(0.04, 0.055, 0.10);
    col = mix(col, col * 0.28 + aoTint * 0.18, ao);

    // Apply crisp graphic-novel ink contour
    col = mix(col, uInkColor, inkMask);

    gl_FragColor = vec4(col, baseSample.a);
  }
`;

/**
 * Post-processing pass delivering Ravenswatch's illustrated graphic-novel look:
 * - Grazing-safe depth silhouette & crease ink lines (0 floor grid artifacts)
 * - 8-tap screen-space contact & corner cavity AO
 */
export class RavenswatchInkPass extends Pass {
  private readonly material: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private depthTexture: THREE.DepthTexture | null;

  constructor(
    depthTexture: THREE.DepthTexture | null,
    cameraNear: number,
    cameraFar: number
  ) {
    super();
    this.depthTexture = depthTexture;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depthTexture },
        uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uCameraNear: { value: cameraNear },
        uCameraFar: { value: cameraFar },
        uInkStrength: { value: 0.84 },
        uAoStrength: { value: 1.08 },
        uInkColor: { value: new THREE.Color(0x07060d) },
      },
      vertexShader: INK_VERT,
      fragmentShader: INK_FRAG,
      depthWrite: false,
      depthTest: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  public setDepthTexture(depthTexture: THREE.DepthTexture | null): void {
    this.depthTexture = depthTexture;
    this.material.uniforms.tDepth!.value = depthTexture;
  }

  public override setSize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.material.uniforms.uTexelSize!.value.set(1 / w, 1 / h);
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    this.material.uniforms.tDiffuse!.value = readBuffer.texture;
    this.material.uniforms.tDepth!.value = readBuffer.depthTexture ?? this.depthTexture;

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
      this.fsQuad.render(renderer);
    }
  }

  public override dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
