---
name: pixel3d
description: >-
  Convert any Three.js WebGL2 3D scene, rigged character, or mini-game into crisp,
  anti-shimmer 60fps retro 16-bit / 8-bit pixel art in real time, complete with
  world-origin pixel-grid camera snapping, 4-subpixel depth+normal outline coverage,
  4x4 Bayer ordered dithering, and a draggable 50/50 3D-vs-pixel split curtain.
  Use whenever a user asks to pixelate a 3D scene, render 3D models as pixel art,
  add a 16-bit/8-bit post-processing pass, fix pixel shimmering/crawling during
  camera movement, or build a 3D-to-pixel comparison demo in Three.js.
---

# pixel3d · Real-Time 3D-to-16-bit Pixelation Skill

Turn any Three.js WebGL2 scene into crisp, stable retro pixel art at 60 FPS — without baking sprite sheets and without naive mosaic shimmer.

A reusable, zero-private-dependency ES module implementation is bundled at:
`templates/pixel3d-pass.js`

---

## When to Use This Skill

- Turning a Three.js 3D scene or rigged `.glb` character into real-time 16-bit or 8-bit pixel art
- Eliminating pixel crawling ("shimmering") when panning or orbiting a pixelated 3D camera
- Building a real-time 3D ↔ 16-bit split-curtain comparison view or multi-level pixel grain switcher
- Styling dynamic 3D lights, shadows, and glowing VFX into cohesive retro pixel aesthetics

Do **not** use this skill for pure 2D pixel-art sprite editors or non-WebGL static image filters.

---

## The 4 Core Shader & Anti-Shimmer Rules

Follow all four rules strictly. Skipping any one of them causes either blurry mosaic soup or distracting edge flicker.

### Rule 1 · Logical Pixel Resolution Presets (`160 / 240 / 320 / native`)

Never pixelate by blurring or sampling a full-resolution canvas with crude UV floor math alone. Render into a 2× supersampled offscreen pipeline and resolve onto an explicit logical pixel lattice:

| Preset Key | Logical Width (16:9 Example) | Color Levels / Channel | Visual Character |
| :--- | :--- | :---: | :--- |
| `native` | Full canvas (`1920×1080`) | `255` | Smooth native 3D (bypass pixel pass) |
| `crisp` | `320` (`320×180`, configurable up to `480×270`) | `22` | Fine HD-2D / modern indie pixel look |
| `16bit` *(default)* | `240` (`240×135`) | `12` | Classic SNES / GBA 16-bit sweet spot |
| `8bit` | `160` (`160×90`) | `8` | Chunky retro arcade 8-bit |

- Compute logical height from viewport aspect ratio: `h = Math.max(1, Math.round(w / aspect))`.
- Render the beauty pass (`colorRT`) at **`2w × 2h` with `samples: 4` MSAA** and the normal+depth pass (`normalRT`) at **`2w × 2h` `NearestFilter`** (`DepthTexture` attached).
- Resolve the post shader into `pixelRT` at **`w × h` with `NearestFilter`**, then blit nearest-neighbor to the full display canvas so every logical pixel block has razor-sharp edges.

### Rule 2 · World-Origin Camera-Space Integer Pixel Grid Snap

When an orthographic camera pans or orbits by fractional logical pixels, every static line and shadow boundary jumps across the lattice (**measured: 6,949 / 32,400 pixels shimmer on a 0.23-px micro-shift**).

Fix it by projecting world origin `(0, 0, 0)` through the orthographic camera and offsetting `projectionMatrix.elements[12]` (X) and `[13]` (Y) so the origin lands on an exact integer logical pixel:

```js
const origin = new THREE.Vector3(0, 0, 0).project(camera);
const dx = (origin.x + 1) * 0.5 * logicalWidth;
const dy = (origin.y + 1) * 0.5 * logicalHeight;
camera.projectionMatrix.elements[12] += (Math.round(dx) - dx) * 2 / logicalWidth;
camera.projectionMatrix.elements[13] += (Math.round(dy) - dy) * 2 / logicalHeight;
camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
```

- Apply this snap **before** both the native 3D pass and the pixel pass so both halves of a 50/50 split curtain share the exact same camera alignment.
- Measured result: micro-shift shimmering drops from **6,949 pixels → 3 pixels**.
- Note: Grid snap stabilizes camera translation. Be honest — orbiting a 3D mesh still resamples diagonal sub-pixel edges, which is why Rule 3 is mandatory.

### Rule 3 · 4-Subpixel Depth + Normal Coverage & Thin-Geometry Thickening

Single-tap Sobel/Roberts edge filters break apart and strobe during a 360° orbit.

- **4-Subpixel Coverage**: For every output logical pixel, sample **4 subpixel footprints** (`±0.25 stepUV`) from the `2w × 2h` depth and normal buffers, evaluate plane-compensated depth silhouettes (`abs(dz * max(0.075, abs(n.z)) - dot(dir, n.xy) * texelSpan)`), surface creases (`1.0 - dot(n, neighborNormal)`), and upward rim highlights, then average the 4 coverages (`* 0.25`) **before** final color quantization.
- **Keep Emissive & VFX Clean**: Temporarily hide additive particles, glow halos, impact rings, and trail meshes (`excludeFromOutline`) during the normal/depth pass so glowing balls and sparks never get wrapped in muddy dark outline squares.
- **Thin Geometry Discipline**: Replace razor-thin wire meshes (fences, tennis nets, racket strings, antennae) that are narrower than 1 logical pixel with continuous mipmapped planes or thickened geometry (`≥ 0.8` world-space texels). Measured result across 360° orbit: net flicker drops **~70%** and racket flicker drops **~78%**.
- **Texture Crispness**: On character diffuse textures, apply slight negative mip bias (e.g., `-0.4`) or crisp canvas textures, and give characters gentle emissive fill (`MeshLambertMaterial` + low-intensity `emissiveMap`) so eyes and key details stay legible at 16-bit and 8-bit.

### Rule 4 · Stepped Color Quantization + 4×4 Bayer Ordered Dithering + 50/50 Split Curtain

- Apply mild unsharp micro-contrast (`c + clamp((c - neighborMean) * 0.50, -0.085, 0.08)`) in sRGB space so faces and props pop without halos.
- Quantize luminance into stepped bands (`8` bands blended at `~46%`) biased by a **4×4 Bayer matrix** (`gl_FragCoord.xy` mod 4), and tint shadows slightly cool while letting bright areas (`l > 0.83`) attenuate dark ink outlines so glowing night-mode lights radiate naturally.
- Apply final per-channel RGB quantization (`levels = 22 / 12 / 8`) with 4×4 Bayer ordered dithering.
- **50/50 Split-Screen Curtain**: Render native 3D to the default framebuffer when `split > 0`, then composite `pixelRT` on top with `if (vUv.x < cut) discard;` when `split < 1`. Optional clean HUD/divider line lets users drag smoothly from `0%` (full pixel) to `100%` (full native 3D).

---

## Step-by-Step Agent Workflow

1. **Copy the template**: Copy `templates/pixel3d-pass.js` into the user's Three.js project (e.g., `src/pixel3d-pass.js`).
2. **Use an OrthographicCamera**: Set up a `THREE.OrthographicCamera` with reasonable near/far bounds (e.g. `near = 0.1`, `far = 65` — tighter `far - near` gives cleaner depth precision).
3. **Wire `createPixel3DPass`**:
   - Pass `renderer` and options (`preset: '16bit'`, `split: 0.5`, `snapGrid: true`).
   - Group additive VFX / particles into an `fxGroup` and pass `excludeFromOutline: [fxGroup]` into `pixelPass.render(scene, camera, opts)`.
4. **Add Interactive Controls** (when requested):
   - Draggable split curtain (`split` `0.0 → 1.0`)
   - 4-level grain selector (`native` / `crisp` / `16bit` / `8bit`)
   - Day / Sunset / Night lighting presets (directional sun + hemisphere fill + optional night spotlights/point light on glowing objects)
   - 360° orbit camera toggle
5. **Run the Acceptance Checklist** before finishing.

---

## Acceptance Verification Checklist

Verify every item in a headless or real browser before delivering:

- [ ] **Micro-Shift Stability**: With `snapGrid: true`, shifting an orthographic camera by `~0.25` logical pixels produces near-zero color changes across static surfaces (target: `< 0.1%` of logical pixels).
- [ ] **360° Orbit Loop Closure**: Orbiting the camera a full `360°` on a paused frame returns to the exact starting frame, and thin props (nets, railings, weapons) stay readable without strobing.
- [ ] **Nearest-Neighbor Sharpness**: Every logical pixel block in `16bit` / `8bit` mode renders with crisp, uniform edges (`NearestFilter` on `pixelRT`, zero bilinear blur).
- [ ] **Clean Glowing VFX**: In night or dark lighting, glowing projectiles, sparks, and halos emit clean pixelated light without black outline boxes around transparent sprites.
- [ ] **Zero Console / WebGL Errors & 60 FPS**: `0` `console.error`, `0` `pageerror`, `0` WebGL `INVALID_*` warnings; steady ~60 FPS at 1080p across `native`, `crisp`, `16bit`, `8bit`, and `50/50` split modes.
- [ ] **Clean Disposal**: Window resize calls `pixelPass.setSize(w, h)` and teardown calls `pixelPass.dispose()`.
