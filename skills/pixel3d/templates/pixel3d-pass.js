/**
 * pixel3d-pass.js — Real-Time 3D-to-16-bit Pixelation Pass for Three.js (WebGL2)
 * MIT License — Copyright (c) 2026 Evan (fanhhh1103)
 *
 * Features:
 *  - 4 resolution presets: 'native' | 'crisp' (320w) | '16bit' (240w) | '8bit' (160w)
 *  - World-origin orthographic pixel-grid snapping (eliminates translation shimmer)
 *  - 2x supersampled beauty (4x MSAA) + depth/normal render targets
 *  - 4-subpixel depth+normal silhouette, crease, and rim coverage
 *  - Unsharp micro-contrast, luminance banding, 4x4 Bayer ordered dithering & RGB quantization
 *  - Real-time draggable 50/50 3D-vs-pixel split curtain overlay
 */

import * as THREE from 'three';

export const PIXEL3D_PRESETS = Object.freeze({
  native: Object.freeze({ id: 0, label: 'Native 3D', width: 0, levels: 255 }),
  crisp: Object.freeze({ id: 1, label: 'Ultra Crisp', width: 320, levels: 22 }),
  '16bit': Object.freeze({ id: 2, label: '16-bit', width: 240, levels: 12 }),
  '8bit': Object.freeze({ id: 3, label: '8-bit', width: 160, levels: 8 }),
});

const PRESET_ORDER = ['native', 'crisp', '16bit', '8bit'];

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const PIXEL3D_FRAG = /* glsl */ `
varying vec2 vUv;

uniform sampler2D beauty;
uniform sampler2D depthMap;
uniform sampler2D norm;
uniform vec2 stepUV;
uniform float levels;
uniform float span;
uniform float depthRange;
uniform float ditherStrength;
uniform float outlineStrength;
uniform vec3 inkBaseColor;

vec3 toSRGB(vec3 lin) {
  vec3 c = max(lin, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float readDepth(vec2 p) {
  return texture2D(depthMap, p).r * depthRange;
}

vec3 readNormal(vec2 p) {
  return texture2D(norm, p).rgb * 2.0 - 1.0;
}

float bayer4x4(vec2 p) {
  ivec2 c = ivec2(mod(floor(p), 4.0));
  const float b[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (b[c.x + c.y * 4] + 0.5) / 16.0 - 0.5;
}

void main() {
  vec3 c = toSRGB(texture2D(beauty, vUv).rgb);

  // Subtle unsharp micro-contrast to preserve eyes and small details at low resolution
  vec3 sum = texture2D(beauty, vUv + vec2(stepUV.x, 0.0)).rgb
           + texture2D(beauty, vUv - vec2(stepUV.x, 0.0)).rgb
           + texture2D(beauty, vUv + vec2(0.0, stepUV.y)).rgb
           + texture2D(beauty, vUv - vec2(0.0, stepUV.y)).rgb;
  vec3 mean = toSRGB(0.25 * sum);
  c += clamp((c - mean) * 0.50, vec3(-0.085), vec3(0.08));

  // Evaluate 4 subpixel footprints independently, then quantize once on the output lattice
  float d = readDepth(vUv);
  float edge = 0.0;
  float crease = 0.0;
  float rimLight = 0.0;

  for (int j = 0; j < 4; j++) {
    vec2 at = vUv + stepUV * vec2(j % 2 == 0 ? -0.25 : 0.25, j < 2 ? -0.25 : 0.25);
    vec3 n = readNormal(at);
    float z = readDepth(at);
    float silhouette = 0.0;
    float fold = 0.0;
    float rim = 0.0;

    for (int i = 0; i < 4; i++) {
      vec2 dir = i == 0 ? vec2(-1.0, 0.0)
               : i == 1 ? vec2( 1.0, 0.0)
               : i == 2 ? vec2( 0.0, 1.0)
                        : vec2( 0.0,-1.0);
      vec2 p = at + stepUV * dir;
      float dz = readDepth(p) - z;
      vec3 other = readNormal(p);

      // Plane-compensated depth difference avoids false stripes on sloped floors
      float plane = abs(dz * max(0.075, abs(n.z)) - dot(dir, n.xy) * span);
      float discontinuity = smoothstep(2.2 * span, 8.0 * span, plane);
      silhouette = max(silhouette, smoothstep(3.5 * span, 10.0 * span, dz) * discontinuity);

      float local = 1.0 - smoothstep(1.6 * span, 5.5 * span, abs(dz));
      float slope = n.y - other.y;
      fold = max(fold, smoothstep(0.32, 0.95, 1.0 - dot(n, other)) * local * smoothstep(-0.35, 0.28, slope));
      rim = max(rim, smoothstep(0.19, 0.72, -slope) * local);
    }

    edge += silhouette * 0.25;
    crease += fold * 0.25;
    rimLight += rim * 0.25;
  }

  edge = smoothstep(0.025, 0.95, edge);

  // Retro palette shaping: crisp saturation, cool shadow tint, stepped luminance + Bayer dither
  float l = dot(c, vec3(0.245, 0.64, 0.115));
  c = mix(vec3(l), c, 1.14);
  c = (c - 0.5) * 1.067 + 0.505;
  c += vec3(-0.025, -0.012, 0.062) * (1.0 - smoothstep(0.06, 0.64, l));

  float dither = bayer4x4(gl_FragCoord.xy) * ditherStrength;
  float band = floor(l * 8.0 + 0.5 + dither) / 8.0;
  c += (band - l) * 0.46;
  c = mix(c, vec3(0.99, 1.0, 0.88), rimLight * 0.115);

  // Distance-attenuated & highlight-safe colored ink outlines
  float farFade = smoothstep(depthRange * 0.34, depthRange * 0.46, d);
  vec3 ink = inkBaseColor + max(c, vec3(0.0)) * 0.16;
  float dark = max(edge * (0.95 - farFade * 0.47), crease * 0.39) * outlineStrength;
  dark *= 1.0 - smoothstep(0.83, 1.0, l) * 0.67;
  c = mix(c, ink, dark);

  // Final RGB quantization on the logical pixel lattice
  c = floor(clamp(c, 0.0, 1.0) * levels + 0.5 + dither) / levels;
  gl_FragColor = vec4(c, 1.0);
}
`;

const SPLIT_OVERLAY_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D img;
uniform float cut;
uniform float lineWidth;
uniform vec3 lineColor;

void main() {
  if (vUv.x < cut) discard;
  vec3 col = texture2D(img, vUv).rgb;
  if (cut > 0.001 && cut < 0.999 && lineWidth > 0.0) {
    float dist = abs(vUv.x - cut);
    if (dist < lineWidth) {
      col = mix(col, lineColor, smoothstep(lineWidth, 0.0, dist));
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

function resolvePreset(preset) {
  if (typeof preset === 'number') {
    const key = PRESET_ORDER[Math.max(0, Math.min(PRESET_ORDER.length - 1, Math.round(preset)))];
    return PIXEL3D_PRESETS[key];
  }
  if (typeof preset === 'string' && PIXEL3D_PRESETS[preset]) {
    return PIXEL3D_PRESETS[preset];
  }
  if (preset && typeof preset === 'object' && typeof preset.width === 'number') {
    return {
      id: preset.id ?? 2,
      label: preset.label ?? 'Custom',
      width: preset.width,
      levels: preset.levels ?? 12,
    };
  }
  return PIXEL3D_PRESETS['16bit'];
}

/**
 * Snap an OrthographicCamera so the projected world origin (0,0,0) lands on
 * an integer logical pixel coordinate. Eliminates translation pixel shimmer.
 *
 * @param {THREE.OrthographicCamera} camera
 * @param {number} logicalWidth
 * @param {number} logicalHeight
 * @returns {[number, number]} Subpixel-aligned screen coordinate of world origin
 */
export function snapCameraToPixelGrid(camera, logicalWidth, logicalHeight) {
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const origin = new THREE.Vector3(0, 0, 0).project(camera);
  const dx = (origin.x + 1) * 0.5 * logicalWidth;
  const dy = (origin.y + 1) * 0.5 * logicalHeight;

  camera.projectionMatrix.elements[12] += ((Math.round(dx) - dx) * 2) / logicalWidth;
  camera.projectionMatrix.elements[13] += ((Math.round(dy) - dy) * 2) / logicalHeight;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

  const verified = new THREE.Vector3(0, 0, 0).project(camera);
  return [(verified.x + 1) * logicalWidth * 0.5, (verified.y + 1) * logicalHeight * 0.5];
}

/**
 * Create a reusable real-time 3D-to-pixel post-processing pass.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {object} [options]
 * @param {'native'|'crisp'|'16bit'|'8bit'|number|object} [options.preset='16bit']
 * @param {number} [options.split=0.5]          0 = full pixel, 0.5 = 50/50 split, 1 = full native 3D
 * @param {boolean} [options.snapGrid=true]     Lock world origin to integer logical pixels
 * @param {number} [options.msaaSamples=4]      Supersampled beauty MSAA sample count (WebGL2)
 * @param {number} [options.ditherStrength=0.17] 4x4 Bayer dither amplitude
 * @param {number} [options.outlineStrength=1.0] Depth+normal outline weight
 * @param {THREE.ColorRepresentation} [options.inkBaseColor=0x091838] Base dark ink tint
 * @param {boolean} [options.showSplitLine=true] Render a clean divider on the split wipe
 * @returns {object} pixel3d pass controller
 */
export function createPixel3DPass(renderer, options = {}) {
  const defaults = {
    preset: options.preset ?? '16bit',
    split: options.split ?? 0.5,
    snapGrid: options.snapGrid ?? true,
    msaaSamples: options.msaaSamples ?? 4,
    ditherStrength: options.ditherStrength ?? 0.17,
    outlineStrength: options.outlineStrength ?? 1.0,
    inkBaseColor: new THREE.Color(options.inkBaseColor ?? 0x091838),
    showSplitLine: options.showSplitLine ?? true,
  };

  const drawingSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(drawingSize);
  let viewportW = Math.max(1, drawingSize.x || renderer.domElement.width || 1920);
  let viewportH = Math.max(1, drawingSize.y || renderer.domElement.height || 1080);

  const colorRT = new THREE.WebGLRenderTarget(480, 270, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    samples: defaults.msaaSamples,
  });

  const normalRT = new THREE.WebGLRenderTarget(480, 270, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  normalRT.depthTexture = new THREE.DepthTexture(480, 270, THREE.UnsignedIntType);

  const pixelRT = new THREE.WebGLRenderTarget(240, 135, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });

  const normalMaterial = new THREE.MeshNormalMaterial();
  const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const postMaterial = new THREE.ShaderMaterial({
    uniforms: {
      beauty: { value: colorRT.texture },
      depthMap: { value: normalRT.depthTexture },
      norm: { value: normalRT.texture },
      stepUV: { value: new THREE.Vector2(1 / 240, 1 / 135) },
      levels: { value: 12 },
      span: { value: 0.04 },
      depthRange: { value: 64.9 },
      ditherStrength: { value: defaults.ditherStrength },
      outlineStrength: { value: defaults.outlineStrength },
      inkBaseColor: { value: defaults.inkBaseColor.clone() },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: PIXEL3D_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const overlayMaterial = new THREE.ShaderMaterial({
    uniforms: {
      img: { value: pixelRT.texture },
      cut: { value: defaults.split },
      lineWidth: { value: defaults.showSplitLine ? 0.0022 : 0.0 },
      lineColor: { value: new THREE.Color(0xffffff) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: SPLIT_OVERLAY_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial);
  quad.frustumCulled = false;

  let currentW = 240;
  let currentH = 135;

  function ensureTargetSizes(w, h) {
    if (w === currentW && h === currentH) return;
    currentW = w;
    currentH = h;
    colorRT.setSize(w * 2, h * 2);
    normalRT.setSize(w * 2, h * 2);
    pixelRT.setSize(w, h);
  }

  function setSize(width, height) {
    viewportW = Math.max(1, Math.round(width));
    viewportH = Math.max(1, Math.round(height));
  }

  /**
   * Render one frame with optional 3D ↔ pixel split curtain.
   *
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera        OrthographicCamera recommended for grid snap
   * @param {object} [frameOpts]
   * @param {'native'|'crisp'|'16bit'|'8bit'|number|object} [frameOpts.preset]
   * @param {number} [frameOpts.split]   0..1 split curtain position
   * @param {boolean} [frameOpts.snapGrid]
   * @param {THREE.Object3D[]} [frameOpts.excludeFromOutline] Objects hidden during normal/depth pass
   * @param {boolean} [frameOpts.showSplitLine]
   * @returns {{ logicalWidth: number, logicalHeight: number, originPixel: [number, number] | null }}
   */
  function render(scene, camera, frameOpts = {}) {
    const preset = resolvePreset(frameOpts.preset ?? defaults.preset);
    const split = Math.max(0, Math.min(1, frameOpts.split ?? defaults.split));
    const snapGrid = frameOpts.snapGrid ?? defaults.snapGrid;
    const exclude = frameOpts.excludeFromOutline ?? [];
    const showLine = frameOpts.showSplitLine ?? defaults.showSplitLine;

    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    const isPixelated = preset.width > 0;
    const aspect = viewportW / viewportH;
    const logicalW = isPixelated ? Math.max(16, Math.round(preset.width)) : viewportW;
    const logicalH = isPixelated ? Math.max(16, Math.round(logicalW / aspect)) : viewportH;

    let originPixel = null;
    if (isPixelated && snapGrid && camera.isOrthographicCamera) {
      originPixel = snapCameraToPixelGrid(camera, logicalW, logicalH);
    }

    renderer.setRenderTarget(null);
    renderer.clear();

    // 1. Render native smooth 3D side (or full screen when preset is 'native')
    if (!isPixelated || split > 0) {
      renderer.render(scene, camera);
    }

    // 2. Render supersampled pixel pass + composite on the right of the split curtain
    if (isPixelated && split < 1) {
      ensureTargetSizes(logicalW, logicalH);

      // 2a. Beauty pass (2x supersampled with MSAA)
      renderer.setRenderTarget(colorRT);
      renderer.clear();
      renderer.render(scene, camera);

      // 2b. Normal + Depth pass (hide additive VFX/particles to avoid dark outline boxes)
      const savedBackground = scene.background;
      const savedOverride = scene.overrideMaterial;
      const savedVisibility = exclude.map((obj) => [obj, obj.visible]);
      for (const [obj] of savedVisibility) obj.visible = false;

      scene.background = null;
      scene.overrideMaterial = normalMaterial;
      renderer.setRenderTarget(normalRT);
      renderer.clear();
      renderer.render(scene, camera);

      scene.overrideMaterial = savedOverride;
      scene.background = savedBackground;
      for (const [obj, vis] of savedVisibility) obj.visible = vis;

      // 2c. Resolve 4-subpixel outline + Bayer quantization onto logical pixel lattice
      const orthoHeight = camera.isOrthographicCamera ? Math.abs(camera.top - camera.bottom) : 4.5;
      const texelSpan = orthoHeight / logicalH;

      postMaterial.uniforms.stepUV.value.set(1 / logicalW, 1 / logicalH);
      postMaterial.uniforms.levels.value = preset.levels;
      postMaterial.uniforms.span.value = texelSpan;
      postMaterial.uniforms.depthRange.value = Math.max(0.01, (camera.far ?? 65) - (camera.near ?? 0.1));

      quad.material = postMaterial;
      renderer.setRenderTarget(pixelRT);
      renderer.render(quad, screenCamera);

      // 2d. Blit nearest-neighbor onto default canvas to the right of the split curtain
      overlayMaterial.uniforms.cut.value = split;
      overlayMaterial.uniforms.lineWidth.value = showLine ? 0.0022 : 0.0;
      quad.material = overlayMaterial;
      renderer.setRenderTarget(null);
      renderer.render(quad, screenCamera);
    }

    renderer.autoClear = prevAutoClear;

    return {
      logicalWidth: logicalW,
      logicalHeight: logicalH,
      originPixel,
    };
  }

  function dispose() {
    colorRT.dispose();
    normalRT.dispose();
    normalRT.depthTexture?.dispose();
    pixelRT.dispose();
    normalMaterial.dispose();
    postMaterial.dispose();
    overlayMaterial.dispose();
    quad.geometry.dispose();
  }

  return {
    render,
    setSize,
    dispose,
    presets: PIXEL3D_PRESETS,
    uniforms: postMaterial.uniforms,
  };
}
