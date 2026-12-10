# Heartbeat · 3D 粒子爱心

一个可实时调参、可用鼠标 / 触控 / 手势控制的 3D 爱心粒子特效，纯前端、零构建、离线可跑。

![桌面端心形](docs/preview-heart.png)

| 星云 | 漩涡 |
| --- | --- |
| ![星云](docs/preview-scatter.png) | ![漩涡](docs/preview-vortex.png) |

| 香槟配色 | 手机竖屏 |
| --- | --- |
| ![香槟](docs/preview-champagne.png) | ![移动端](docs/preview-mobile.png) |

---

## 1. 快速运行

项目是纯静态页面 + ES Module，没有打包步骤，但**必须通过 HTTP 访问**（`file://` 下 `import` 与 `fetch` 会被浏览器拦截）。

```bash
# 任选一种
cd heart && python -m http.server 8123
cd heart && npx serve .
```

然后打开 <http://127.0.0.1:8123/index.html>。

- 首次进入会有一段引导卡，点「进入心动」即可（会尝试申请摄像头；拒绝也不影响任何功能）。
- 想跳过引导 / 隐藏 UI 直接看效果：
  - `index.html?intro=0` —— 跳过引导卡
  - `index.html?ui=0` —— 隐藏全部 HUD，只留画面（适合录屏 / 投屏）
  - `index.html?nofade=1` —— 跳过 0.9s 的场景淡入（截图、录屏用）

### 离线与网络依赖

| 资源 | 位置 | 是否需要联网 |
| --- | --- | --- |
| three.js r160（含 addons：OrbitControls / EffectComposer / UnrealBloomPass / OutputPass） | `vendor/three/` | 否 |
| MediaPipe tasks-vision 0.10.3 bundle + WASM | `vendor/mediapipe/` | 否 |
| 手势模型 `hand_landmarker.task` | 未内置 | **是**（见下） |

手势模型约 7.5MB，没有随仓库一起分发。若要完全离线使用手势：把 `hand_landmarker.task` 放到 `vendor/mediapipe/hand_landmarker.task`，`js/gestures.js` 会优先读取本地文件，读不到才回落到 CDN。模型缺失时页面只会在状态胶囊上提示「手势不可用」，其余交互不受影响。

---

## 2. 原项目分析

参考项目：<https://github.com/Timo8848/gesture-Christmas_tree-3d_with_photo>（MIT，Copyright 2025 Pan Wang）。

### 2.1 结构与技术栈

README 里没有构建步骤，仓库本身就是可部署产物：

```
index.html            入口，importmap 指向 three@0.160.0 + @mediapipe/tasks-vision@0.10.3
js/config.js          CONFIG（配色/画质档/相机/手势阈值）+ STATE + applyQuality()
js/scene.js           渲染器、PMREM 环境、4 灯、OrbitControls、EffectComposer + UnrealBloomPass、雾
js/tree.js            圣诞树主体：按几何/材质分组的 InstancedMesh、树顶星 billboard、金尘
js/particle.js        单个粒子的两套目标位置插值（树形 / 散开），damp() 缓动
js/snow.js            雪花 Points（CanvasTexture 径向渐变）
js/photos.js          照片纹理：manifest.json → Unsplash 兜底 → Canvas 占位图，黄金角螺旋贴到锥面
js/gestures.js        MediaPipe HandLandmarker + 21 点骨架绘制 + 手势判据
js/ui.js              HUD、参数面板、快捷键、localStorage 引导标记
js/capture.js         composer.render() 后 drawImage 到 2D canvas，叠标题，导出 PNG
js/demo.js            ?demo=1 自动轮播三种状态
js/main.js            启动顺序编排
css/style.css         午夜蓝渐变底 + 金色系 HUD
```

技术栈：three.js r160（ES Module + importmap，**无打包器**）、MediaPipe tasks-vision 0.10.3、原生 DOM/CSS。

### 2.2 渲染流程

1. `applyQuality()` 依设备选档（high 1500 / medium 1000 / low 700 个实例），支持 `?quality=` 强制。
2. `initScene()`：`WebGLRenderer({alpha:true})` + Reinhard 色调映射（exposure 2.2）+ PMREM 室内环境 + 四盏灯 + `FogExp2(0.015)`。
3. `EffectComposer` + `UnrealBloomPass(strength .5, radius .4, threshold .65)` 出辉光。
4. `animate()` 里由 `STATE.mode` 驱动粒子在 `posTree` / `posScatter` 之间插值，`mainGroup` 整体自转，相机不做位移。

### 2.3 可复用 / 需改造 / 需替换

| 模块 | 判断 | 说明 |
| --- | --- | --- |
| 画质分档 + `?quality=` 覆盖 | 直接复用 | 逻辑清晰，`hasOwnProperty` 做了参数校验 |
| 状态机（TREE / SCATTER / FOCUS）+ 粒子插值 | 改造复用 | 三态换成「心形 / 星云 / 漩涡」，位置生成换成隐式曲面采样 |
| Bloom + 色调映射 + 雾 | 改造复用 | 本项目保留 Bloom，雾改为自定义背景球（见 4.4） |
| 手势判据（比例法） | 改造复用 | 保留「指尖伸展比 + 捏合比」思路，映射改成四种手势 |
| 照片纹理 / 黄金角贴图 | 不采用 | 本项目是粒子形态，不需要照片；但其「manifest → 兜底 → 占位」的降级链路值得借鉴 |
| InstancedMesh 圣诞树 | 替换 | 换成 `THREE.Points` 单 draw call 的万级粒子 |
| CSS/HUD 设计语言 | 改造复用 | 沿用「深底 + 香槟金 + 玻璃面板」的质感，重写为爱心主题 |

### 2.4 本项目沿用的工程约定

- 手势永远是**增强**：摄像头、模型、WASM 任一环节失败都只降级，鼠标 / 触控 / 键盘 / 面板照常可用。
- 单文件单一职责，模块之间只通过 `CONFIG` / `STATE` / `params` 三个对象通信。
- 一切可调项都能在运行时改，不重启场景。
- 无打包、无框架、无外部服务依赖（手势模型除外，且可本地化）。

---

## 3. 运行架构

```
index.html          入口：importmap + HUD 骨架 + 内联早错处理（window.__fatal）
css/style.css       主题变量、HUD、面板、引导卡、移动端断点
js/config.js        PALETTES / CONFIG / STATE / defaultParams / applyQuality / applyPaletteToCss
js/heart.js         爱心隐式曲面采样 + 星云/漩涡目标点 + HeartField + heartbeat + createStars
js/shaders.js       爱心粒子与星空的顶点/片元着色器
js/scene.js         Stage：渲染器、相机、OrbitControls、Bloom、背景球、指针对世界坐标
js/gestures.js      GestureController：摄像头 → HandLandmarker → 手势事件 + 指尖斥力
js/ui.js            Hud：参数面板（按 schema 生成）、快捷键、toast、引导卡
js/capture.js       capturePNG：合成标题后导出截图
js/main.js          启动编排与主循环
vendor/             离线化的 three r160 与 mediapipe bundle/WASM
```

启动顺序（`js/main.js`）：`applyQuality()` → 参数 → `Stage` → `HeartField` → 星空 → 配色 → `Hud` → `GestureController` → 主循环 → 收起 loading → 引导卡 → 异步启动手势。手势加载失败不会阻塞渲染。

---

## 4. 关键实现

### 4.1 爱心形状：隐式曲面 + 径向二分

不用参数方程，直接用三次隐式曲面：

```
F(x, y, z) = (x² + 9/4·y² + z² − 1)³ − x²z³ − 9/80·y²z³
```

曲面内部 `F < 0`。采样时在单位球上均匀取方向 `d`，沿射线对 `F=0` 二分 26 次得到表面点 `t`：

- 为了得到**体积感**而不是空壳，约 16% 的粒子沿射线缩进（`shrink = 0.34 + rand^0.7 · 0.56`），并用顶点属性 `aInner` 标记，着色器里对它降低亮度、缩小尺寸。
- 拒绝采样按 `min(1, t²·1.15)` 做面积加权，避免尖角处粒子过密。
- 映射到世界坐标：`(x, z − 0.12, y) × 8.4`，得到高度约 20 个世界单位、正面朝 +Z 的直立爱心。
- 法线用解析梯度：`gx = 6x·q² − 2x·z³`，`gy = 13.5y·q² − 0.225y·z³`，`gz = 6z·q² − 3x²z² − 0.3375y²z³`，其中 `q = x² + 2.25y² + z² − 1`。法线只用于边缘高光计算，不参与光照。

### 4.2 粒子着色器

全部粒子共用一个 `BufferGeometry` + 一个 `ShaderMaterial`，**一次 draw call**（`renderer.info.render.calls === 1`）。

顶点属性：`position`（心形）、`aScatter`（星云）、`aVortex`（漩涡）、`aNormal`、`aSeed`（随机/尺寸/相位/延迟）、`aInner`。

- 形态过渡按粒子错峰：`s = smoothstep(delay, delay + 0.5, uScatter)`，所以散开是「一层层散」而不是整体缩放。
- 星云：绕 Y 轴慢转；漩涡：在 XY 平面按半径旋转，形成双臂旋涡。
- 指针斥力：`smoothstep(uPointerRadius, 0, dist) * uPointerForce`，把 `uPointer` 是**局部坐标**（由 `group.worldToLocal()` 换算）。
- 点尺寸：`size × uPixelRatio × uViewScale × (30 / max(1, -mv.z))`，`uViewScale` 补偿「窄屏为了装下爱心必须拉远相机」带来的视觉缩小。
- 片元：圆形 sprite（`core = smoothstep(1.0, 0.35, d*1.55)`）+ 加色混合，并显式 `#include <tonemapping_fragment>` / `<colorspace_fragment>`，保证和 Bloom、sRGB 输出管线一致。

### 4.3 心跳

`heartbeat(time, bpm)` 生成「咚—哒」双峰包络（0.08 / 0.26 相位，第二峰 0.62 倍），周期 `60/bpm`，再叠一层极轻的正弦呼吸，避免两次搏动之间完全静止。包络同时驱动尺寸、亮度与轻微外扩。

### 4.4 背景：必须在场景里

开了 `EffectComposer` + `OutputPass` 之后画布是不透明的，CSS 的 `body` 渐变会被完全遮住。所以背景改成场景内一个半径 280 的反面球，用 `ShaderMaterial` 画「上暗下更暗 + 随配色变化的辉光 + 暗角」，`renderOrder = -100`、`depthWrite/depthTest = false`，配色切换时同步换 uniform。这样桌面端与移动端、Bloom 开关与否，背景表现一致。

### 4.5 手势（MediaPipe HandLandmarker）

- 手掌中心取 `(landmark[0] + landmark[9]) / 2`，映射成 NDC 指针位置（预览是镜像的，x 要取反）。
- 伸展度用**比例**而非绝对长度：`dist(tip, wrist) / dist(pip, wrist) > 1.22`，与手离镜头远近无关。
- 映射：握拳 → 心形，张开手掌 → 星云，捏合 → 漩涡，剪刀手 → 换配色；连续 5 帧一致才触发，避免抖动。
- 循环里先排下一帧再推理，单帧异常不会让整条 rAF 链断掉；连续 30 帧异常才判定失败并降级。

---

## 5. 交互与快捷键

| 操作 | 效果 |
| --- | --- |
| 拖拽 | 旋转视角（OrbitControls） |
| 滚轮 / 双指捏合 | 缩放 |
| 鼠标 / 手指移动 | 粒子被推开（指尖斥力） |
| 点「参数」 | 展开 / 收起控制台 |
| 点相机图标 | 开启 / 关闭手势识别 |
| 点下载图标 | 导出 PNG（含标题与渐变底） |
| `H` | 隐藏 / 显示整个 HUD |
| `P` | 展开 / 收起控制台 |
| `1` `2` `3` | 心形 / 星云 / 漩涡 |
| `R` | 恢复默认参数 |
| `S` | 保存 PNG |
| `C` | 开 / 关摄像头 |
| `Space` | 暂停 / 继续 |

---

## 6. 参数表

面板里的滑块与开关都直接改 `params`，即时生效。

| 分组 | 参数 | 范围 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| 粒子 | 数量 | 2000 – 40000 | 按画质档 | 改完 220ms 防抖重建几何 |
| | 尺寸 | 1 – 8 | 2.7 | `gl_PointSize` 基准 |
| | 不透明度 | 0.2 – 1 | 0.85 | 加色混合的总强度 |
| | 漂浮幅度 | 0 – 2 | 0.55 | 每颗粒子的自由漂移 |
| | 辉光强度 | 0.3 – 2.2 | 1.0 | 边缘高光与加色增益 |
| 动画 | 心率 | 30 – 150 BPM | 64 | 心跳周期 |
| | 心跳强度 | 0 – 2 | 1.0 | 心跳对尺寸/亮度的影响 |
| | 自转速度 | 0 – 0.4 | 0.055 | 弧度/秒 |
| | 自动旋转 | 开 / 关 | 开 | 检测到手时自动停转，交还控制权 |
| 交互 | 斥力强度 | 0 – 5 | 1.9 | 指针推开粒子的力度 |
| | 斥力半径 | 2 – 16 | 6 | 影响范围（世界单位） |
| | 星云半径 | 0.5 – 1.9 | 1.0 | 星云/漩涡整体半径倍率 |

固定参数在 `js/config.js`：`CONFIG.camera`（fov 38、distance 46、16–90 缩放范围）、`CONFIG.quality`（三档数量/星星/DPR）、`CONFIG.gestures`（各项阈值）。

### URL 参数

| 参数 | 取值 | 作用 |
| --- | --- | --- |
| `quality` | `high` / `medium` / `low` | 强制画质档 |
| `mode` | `heart` / `scatter` / `vortex` | 初始形态（直接跳到该形态，不做过渡） |
| `palette` | `rose` / `champagne` / `aurora` / `ember` | 初始配色 |
| `count` | 500 – 200000 | 强制粒子数 |
| `intro` | `0` / `1` | 是否显示引导卡 |
| `ui` | `0` | 隐藏 HUD |
| `gesture` | `off` | 不自动请求摄像头 |
| `nofade` | `1` | 跳过场景淡入（截图用） |

例：`index.html?mode=vortex&palette=aurora&quality=low&intro=0`

---

## 7. 性能与兼容

**成本模型**：一次 draw call，瓶颈在顶点着色器（每帧 ~16k 粒子）和填充率（大尺寸 sprite + Bloom），不在 CPU 侧。

| 档位 | 粒子 | 星空 | 像素比上限 | 触发条件（`detectTier()`） |
| --- | --- | --- | --- | --- |
| high | 16000 | 760 | 2.0 | 桌面 + 多核 |
| medium | 10000 | 480 | 1.6 | 触屏设备 / ≤4 核 |
| low | 5500 | 300 | 1.25 | 触屏且窄屏或 ≤4 核 |

- **Bloom 只在 high 档启用**，中低档直接渲染到画布，省掉整条后处理链路。
- 像素比按档位封顶（不要用 `devicePixelRatio` 原值，3x 屏上直接是 9 倍填充率）。
- 窗口 resize 有 120ms 防抖；`resize()` 会保留用户的缩放（比自动取景更远时才保留），并重新计算 `uViewScale`。
- 指针事件用 `passive` 监听，空闲 2.2s 自动清除斥力，避免鼠标停住时粒子一直被顶开。
- 移动端实测建议：`low` 档 + 5500 粒子在主流安卓机型可稳定 55–60fps；如果是低端机，把粒子数降到 3000 以内、关掉自动旋转。
- 兼容性：需要 WebGL2 与 ES Module（Chrome 90+ / Safari 15+ / Firefox 90+）。`prefers-reduced-motion` 下会关闭 HUD 的漂浮动画。
- 手势需要 `getUserMedia`（必须 HTTPS 或 localhost），否则只会提示不可用，不影响其它功能。

---

## 8. 相对原项目的改造点

1. **几何**：圣诞树（InstancedMesh + 盒/球/拐杖糖）→ 隐式曲面采样的万级 `Points`，draw call 从「每材质一次」降到 1 次。
2. **状态**：三态（树 / 散开 / 聚焦）→ 心形 / 星云 / 漩涡，过渡改为按粒子错峰。
3. **背景**：CSS 渐变在启用后处理后会失效 → 用反面球着色器重建背景，随配色变化。
4. **手势**：保留比例判据，手势从「聚焦照片」改为「切换形态 / 配色」，并增加指尖斥力。
5. **控制**：新增参数面板（12 项，运行时生效）、URL 预设、键盘快捷键、PNG 导出。
6. **工程**：three 与 mediapipe 全部本地化，去掉对 jsDelivr / Google Fonts 的运行时依赖（字体回落系统衬线），只保留手势模型的 CDN 兜底。

### 可以继续做的扩展

- **照片爱心**：把原项目的 `photos.js` 接回来，用爱心表面点作为贴图锚点，做成「照片拼成的 3D 爱心」。
- **更多形态**：玫瑰、蝴蝶、字母；只要给出「目标点数组」，`HeartField` 的插值结构可以直接复用。
- **音频驱动**：接 WebAudio 的 `AnalyserNode`，用低频能量替换 `heartbeat()`，做「跟着音乐跳动」。
- **录制**：`capture.js` 已有单帧合成，换成 `MediaRecorder` + `canvas.captureStream()` 即可导 WebM。
- **参数持久化**：把 `params` 存到 localStorage / URL hash，做「可分享的调参链接」。

---

## 9. 许可与致谢

- 本项目基于 [Timo8848/gesture-Christmas_tree-3d_with_photo](https://github.com/Timo8848/gesture-Christmas_tree-3d_with_photo)（MIT，Copyright 2025 Pan Wang）的架构与交互思路二次开发，原项目的 HUD 设计语言、画质分档与手势判据均被沿用或改造。
- 渲染：[three.js](https://threejs.org/)（MIT）。
- 手势：[MediaPipe Tasks Vision](https://developers.google.com/mediapipe)（Apache-2.0）。
- 本仓库代码同样以 MIT 协议提供；`vendor/` 下的三方文件遵循各自许可证。
