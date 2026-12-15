# pixel3d-skill

Turn any Three.js WebGL2 3D scene into crisp, 60fps retro **16-bit / 8-bit pixel art** — without hand-drawing frame-by-frame sprites and without blurry mosaic shimmer.

把任意 Three.js WebGL2 3D 场景实时压成 **60 帧复古 16-bit / 8-bit 像素风**——不用逐帧手绘多角度动画，也不会像普通马赛克滤镜那样镜头一动就满屏乱闪。

- **Live Demo / 在线演示**：https://fanhhh1103.github.io/ai-girls-3d-to-pixel-tennis/
- **License / 协议**：MIT

---

## Install / 一行安装

```bash
npx skills add fanhhh1103/pixel3d-skill
```

Works with AI coding tools that support Agent Skills (Codex, Claude Code, Cursor, etc.). Once installed, just describe what you want in plain language and your AI agent will apply the full anti-shimmer 3D-to-pixel pipeline automatically.

---

## Why Not a Simple Mosaic Filter? / 实测防抖数据

A naive low-res pixel filter causes severe pixel crawling and broken edges as soon as the camera pans or orbits. `pixel3d` fixes this with orthographic world-origin pixel-grid snapping, 4-subpixel depth/normal edge coverage, 4×4 Bayer ordered dithering, and thin-mesh readability rules.

| Measured Metric (240×135 logical 16-bit, 32,400 px) | Naive Pixelation (Snap OFF) | `pixel3d` Pipeline (Snap ON + 4-Tap Edge) | Improvement |
| :--- | :---: | :---: | :---: |
| Shimmering pixels on 0.23-px horizontal micro-shift | **6,949 px** | **3 px** | **-99.96%** |
| Mean net luminance flicker across 360° orbit (0–255) | 17.94 | **3.89–5.31** | **~70–78% calmer** |
| Mean racket edge flicker across 360° orbit (0–255) | 13.45 | **2.95–3.97** | **~70–78% calmer** |
| Real-time WebGL2 frame rate at 1920×1080 | 60 FPS | **59.8–60.0 FPS** | Stable 60 FPS |

---

## 3 Starter Prompts / 3 句上手示例提示词

After installing `pixel3d-skill`, drop your `.glb` character or Three.js scene into your project and say:

1. **基础转 16-bit 像素 + 拉幕对比**
   > 使用 `pixel3d` skill，把我当前这个 Three.js 3D 场景实时压成 16-bit 像素风，保持正交相机世界原点对齐像素网格防抖动，并加上可以左右拖动的 50/50 原生 3D / 像素对比中线。
2. **四档颗粒切换 + 360° 绕场测试**
   > 基于 `pixel3d` skill 加上四档颗粒切换（原生 3D / 320 细颗粒 / 240 16-bit / 160 8-bit），再加一个 360° 绕场运镜按钮，顺便把场景里特别细的栏杆和网线加粗，确保转镜不断线。
3. **日落 / 夜场动态发光像素化**
   > 帮我给这个 `pixel3d` 场景加上晴昼、日落和夜场三档灯光切换，把粒子和发光特效排除在描边通道之外，让夜场里的发光物体能在像素地面上实时照出动态光晕。

---

## Quick Usage (Template API) / 模板快速接入

The skill bundles a zero-private-dependency ES module at `skills/pixel3d/templates/pixel3d-pass.js`:

```js
import * as THREE from 'three';
import { createPixel3DPass } from './pixel3d-pass.js';

const pixelPass = createPixel3DPass(renderer, {
  preset: '16bit', // 'native' | 'crisp' (320w) | '16bit' (240w) | '8bit' (160w)
  split: 0.5,      // 0 = full pixel, 0.5 = 50/50 wipe, 1 = full native 3D
  snapGrid: true,
});

// In your animation loop:
pixelPass.render(scene, orthoCamera, {
  preset: '16bit',
  split: 0.5,
  excludeFromOutline: [vfxGroup], // Keep glowing VFX & particles clean
});
```

---

## Repository Structure / 仓库结构

```text
pixel3d-skill/
├── LICENSE
├── README.md
└── skills/
    └── pixel3d/
        ├── SKILL.md                   # Agent skill instructions, 4 core rules & QA checklist
        └── templates/
            └── pixel3d-pass.js        # Reusable Three.js WebGL2 real-time pixelation pass
```
