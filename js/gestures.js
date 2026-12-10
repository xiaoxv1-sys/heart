/**
 * 手势控制（MediaPipe HandLandmarker）。
 *
 * 设计原则和参考项目一致：手势是「增强」而不是「依赖」。
 * 摄像头拒绝、模型加载失败、WASM 不支持 —— 任何一步失败都只降级，
 * 鼠标 / 触控 / 键盘 / 面板全部照常可用。
 *
 * 手势映射：
 *   握拳 → 心形    张开手掌 → 星云    捏合 → 漩涡    剪刀手 → 换配色
 *   手掌位置 → 指尖斥力 + 轻微转动
 */

import { CONFIG, STATE } from './config.js';

/** MediaPipe 手部 21 点连线，用于在预览上画骨架。 */
const CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
];

const TIP = [4, 8, 12, 16, 20];
const PIP = [2, 6, 10, 14, 18];

const lerp = (a, b, t) => a + (b - a) * t;

export class GestureController {
    /**
     * @param {object} opts
     * @param {HTMLVideoElement} opts.video
     * @param {HTMLCanvasElement} [opts.overlay]
     * @param {(e: {type: string, mode?: string}) => void} opts.onEvent
     * @param {(s: {status: string, message: string}) => void} opts.onState
     */
    constructor({ video, overlay, onEvent, onState }) {
        this.video = video;
        this.overlay = overlay;
        this.onEvent = onEvent || (() => {});
        this.onState = onState || (() => {});

        this.landmarker = null;
        this.stream = null;
        this.running = false;
        this.ready = false;
        this.errorFrames = 0;
        this.lastVideoTime = -1;
        this.lastDetect = 0;

        // 平滑后的手掌中心（NDC）
        this.pointer = { x: 0, y: 0, active: false };
        this.pointerTarget = { x: 0, y: 0, active: false };

        this.gesture = 'none';
        this.gestureFrames = 0;
        this.pendingGesture = 'none';
        this.phase = 0;

        this._loop = this._loop.bind(this);
        this._raf = 0;
    }

    get supported() {
        return !!(navigator.mediaDevices?.getUserMedia && window.WebGL2RenderingContext);
    }

    /** 请求摄像头 → 加载模型 → 开始检测。任何一步失败都会抛错，由调用方降级。 */
    async start() {
        if (this.running) return true;
        if (!this.supported) throw new Error('当前浏览器不支持摄像头或 WebGL2');

        this.onState({ status: 'loading', message: '正在请求摄像头权限…' });

        this.stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
                facingMode: 'user',
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 30, max: 30 },
            },
        });

        this.video.srcObject = this.stream;
        await this.video.play();

        this.onState({ status: 'loading', message: '正在加载手势模型…' });
        await this._loadModel();

        this.ready = true;
        this.running = true;
        this.errorFrames = 0;
        this.lastVideoTime = -1;
        this.onState({ status: 'ready', message: '手势已就绪' });

        this._raf = requestAnimationFrame(this._loop);
        return true;
    }

    async _loadModel() {
        const vision = await import('@mediapipe/tasks-vision');

        // 本地 vendor 优先（离线可用），没有就打 CDN
        const localWasm = './vendor/mediapipe/wasm';
        const localModel = './vendor/mediapipe/hand_landmarker.task';
        const { wasmPath, modelPath } = CONFIG.gestures;

        const candidates = [
            { wasm: localWasm, model: localModel, delegate: 'GPU' },
            { wasm: localWasm, model: localModel, delegate: 'CPU' },
            { wasm: wasmPath, model: modelPath, delegate: 'GPU' },
            { wasm: wasmPath, model: modelPath, delegate: 'CPU' },
        ];

        let lastErr = null;
        for (const c of candidates) {
            try {
                const fileset = await vision.FilesetResolver.forVisionTasks(c.wasm);
                this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
                    baseOptions: {
                        modelAssetPath: c.model,
                        delegate: c.delegate,
                    },
                    runningMode: 'VIDEO',
                    numHands: 1,
                    minHandDetectionConfidence: 0.55,
                    minHandPresenceConfidence: 0.5,
                    minTrackingConfidence: 0.5,
                });
                return;
            } catch (err) {
                lastErr = err;
                // 本地文件 404 就试下一组，别把整个流程卡死
                console.warn('[gesture] 模型加载失败，尝试下一种配置', c, err);
            }
        }
        throw lastErr ?? new Error('手势模型加载失败');
    }

    _loop(now) {
        if (!this.running) return;
        this._raf = requestAnimationFrame(this._loop);

        const v = this.video;
        if (!this.landmarker || v.readyState < 2) return;

        // 视频没出新帧就跳过，省下整条推理链路
        if (v.currentTime === this.lastVideoTime) return;
        this.lastVideoTime = v.currentTime;

        // 30fps 上限
        if (now - this.lastDetect < 28) return;
        this.lastDetect = now;

        let result = null;
        try {
            result = this.landmarker.detectForVideo(v, now);
            this.errorFrames = 0;
        } catch (err) {
            // 关键：循环在检测「之前」就已经排好，异常不会杀死 rAF
            this.errorFrames++;
            if (this.errorFrames > 30) {
                console.warn('[gesture] 连续检测失败，停止手势', err);
                this.stop();
                this.onState({ status: 'error', message: '手势识别异常，已切回鼠标控制' });
            }
            return;
        }

        this._consume(result, now);
    }

    _consume(result, now) {
        const hands = result?.landmarks ?? [];
        const lm = hands[0];

        if (!lm) {
            STATE.hand.detected = false;
            this.pointerTarget.active = false;
            this._setGesture('none');
            this._drawOverlay(null);
            return;
        }

        STATE.hand.detected = true;

        // ---- 手掌中心（用腕 + 中指根的中点，比单个 keypoint 稳） ----
        const cx = (lm[0].x + lm[9].x) * 0.5;
        const cy = (lm[0].y + lm[9].y) * 0.5;
        // 预览是镜像的，所以 x 要翻过来；MediaPipe 的 y 向下
        this.pointerTarget.x = 1 - 2 * cx;
        this.pointerTarget.y = 1 - 2 * cy;
        this.pointerTarget.active = true;

        // ---- 手势判定 ----
        const handSize = Math.max(1e-4, dist(lm[0], lm[9]));
        const pinchDist = dist(lm[4], lm[8]) / handSize;

        // 单指伸直程度：指尖比 pip 离腕更远 = 伸直
        const ratios = [8, 12, 16, 20].map((tip, i) =>
            dist(lm[tip], lm[0]) / Math.max(1e-4, dist(lm[PIP[i + 1]], lm[0]))
        );
        const straight = ratios.map((r) => r > 1.22);
        const openCount = straight.filter(Boolean).length;
        const thumbOut = dist(lm[4], lm[0]) / handSize > 1.55;

        let g = 'none';
        if (pinchDist < CONFIG.gestures.pinchRatio) {
            g = 'pinch';
        } else if (openCount === 0) {
            g = 'fist';
        } else if (straight[0] && straight[1] && !straight[2] && !straight[3]) {
            g = 'peace';
        } else if (openCount >= 3 && thumbOut) {
            g = 'open';
        }

        this._setGesture(g);
        this._drawOverlay(lm);
    }

    /** 需要连续 5 帧稳定才切换，避免手指一抖就跳模式。 */
    _setGesture(g) {
        if (g === this.gesture) {
            this.gestureFrames = 0;
            return;
        }
        if (g !== this.pendingGesture) {
            this.pendingGesture = g;
            this.gestureFrames = 1;
            return;
        }
        this.gestureFrames++;
        if (this.gestureFrames < 5) return;

        this.gesture = g;
        this.gestureFrames = 0;

        if (g === 'open') this.onEvent({ type: 'mode', mode: 'scatter' });
        else if (g === 'fist') this.onEvent({ type: 'mode', mode: 'heart' });
        else if (g === 'pinch') this.onEvent({ type: 'mode', mode: 'vortex' });
        else if (g === 'peace') this.onEvent({ type: 'palette' });
    }

    _drawOverlay(lm) {
        const cv = this.overlay;
        if (!cv) return;
        const ctx = cv.getContext('2d');
        if (!ctx) return;

        const w = cv.width;
        const h = cv.height;
        ctx.clearRect(0, 0, w, h);
        if (!lm) return;

        // 归一化坐标 → 画布（同样按镜像翻 x）
        const px = (p) => (1 - p.x) * w;
        const py = (p) => p.y * h;

        ctx.lineWidth = Math.max(1, w / 160);
        ctx.strokeStyle = 'rgba(255, 214, 170, 0.85)';
        ctx.beginPath();
        for (const [a, b] of CONNECTIONS) {
            ctx.moveTo(px(lm[a]), py(lm[a]));
            ctx.lineTo(px(lm[b]), py(lm[b]));
        }
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 246, 232, 0.95)';
        for (let i = 0; i < lm.length; i++) {
            const r = TIP.includes(i) ? 3.2 : 2.0;
            ctx.beginPath();
            ctx.arc(px(lm[i]), py(lm[i]), r * (w / 320), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    /** 每帧调用：把指尖位置平滑一下，写进 STATE 供粒子场使用。 */
    update(dt) {
        const k = Math.min(1, dt * 9);
        this.pointer.x = lerp(this.pointer.x, this.pointerTarget.x, k);
        this.pointer.y = lerp(this.pointer.y, this.pointerTarget.y, k);
        this.pointer.active = this.pointerTarget.active;

        STATE.hand.detected = this.pointerTarget.active;
        STATE.hand.x = this.pointer.x;
        STATE.hand.y = this.pointer.y;

        // 手势活跃时，用掌心位置接管指针与「不要自转」
        if (this.pointer.active) {
            STATE.pointer.active = true;
            STATE.pointer.x = this.pointer.x;
            STATE.pointer.y = this.pointer.y;
        }
    }

    get currentGesture() {
        return this.gesture;
    }

    stop() {
        this.running = false;
        cancelAnimationFrame(this._raf);

        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        if (this.video) this.video.srcObject = null;

        this.pointerTarget.active = false;
        this.pointer.active = false;
        STATE.hand.detected = false;
        this.gesture = 'none';

        const ctx = this.overlay?.getContext('2d');
        if (ctx && this.overlay) ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);

        this.onState({ status: 'off', message: '摄像头已关闭' });
    }

    dispose() {
        this.stop();
        try { this.landmarker?.close?.(); } catch { /* 忽略关闭异常 */ }
        this.landmarker = null;
        this.ready = false;
    }
}

function dist(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = (a.z ?? 0) - (b.z ?? 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
