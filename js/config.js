/**
 * 全局配置、配色与运行时状态。
 *
 * 一次调参入口：数值改这里，视觉走 ui.js 的面板（运行时改的是 params 对象）。
 */

/** 四套配色：核心色 / 边缘高光 / 点缀色 / 背景。 */
export const PALETTES = {
    rose: {
        label: '玫瑰金',
        core: 0xff2f6b,
        edge: 0xffd7a1,
        accent: 0xa874ff,
        bg1: '#2a0a1c',
        bg2: '#08030c',
        accentCss: '#ff7fa5',
    },
    champagne: {
        label: '香槟',
        core: 0xffa53d,
        edge: 0xfff2c9,
        accent: 0xff5f8d,
        bg1: '#241607',
        bg2: '#070403',
        accentCss: '#ffc478',
    },
    aurora: {
        label: '极光',
        core: 0x2fe3c4,
        edge: 0xd6fff4,
        accent: 0x7f7bff,
        bg1: '#062028',
        bg2: '#020608',
        accentCss: '#6bf0d6',
    },
    ember: {
        label: '余烬',
        core: 0xff4a1f,
        edge: 0xffcf74,
        accent: 0xff2069,
        bg1: '#260806',
        bg2: '#080302',
        accentCss: '#ff7a4d',
    },
};

export const CONFIG = {
    /**
     * 粒子数量按设备分档。全部粒子共用一个 BufferGeometry + 一次 draw call，
     * 真正的成本在顶点着色器和填充率上，所以移动端主要降数量与 DPR。
     */
    quality: {
        high:   { count: 16000, stars: 760, dpr: 2.0,  label: '高' },
        medium: { count: 10000, stars: 480, dpr: 1.6,  label: '中' },
        low:    { count: 5500,  stars: 300, dpr: 1.25, label: '低' },
    },

    /** 爱心隐式曲面的世界尺寸：整体高度约 20 个世界单位。 */
    heart: {
        scale: 8.4,
        lift: -0.12,        // 隐式曲面 z 的实际重心偏移，让视觉中心落在原点
        surfaceBand: 0.0,
    },

    particles: {
        // count 由 applyQuality() 填入
        count: 20000,
        size: 2.7,          // gl_PointSize 基准（再乘 DPR 和透视）
        opacity: 0.85,
        float: 0.55,        // 漂浮幅度
    },

    animation: {
        bpm: 64,            // 心跳速度
        pulse: 1.0,         // 心跳强度
        spin: 0.055,        // 自动旋转（弧度/秒）
        pointerForce: 1.9,  // 指针斥力强度
        pointerRadius: 6.0,
        spread: 1.0,        // 星云半径倍率
    },

    camera: {
        fov: 38,
        distance: 46,
        minDistance: 16,
        maxDistance: 90,
    },

    gestures: {
        fistExtensionRatio: 1.5,
        openExtensionRatio: 1.7,
        pinchRatio: 0.35,
        minHandSize: 0.02,
        /** 默认自动请求摄像头；?gesture=off 可完全关闭。 */
        autoStart: true,
        modelPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        wasmPath: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm',
    },
};

/** 运行时状态（模块间共享）。 */
export const STATE = {
    mode: 'heart',              // heart | scatter | vortex
    hand: { detected: false, x: 0, y: 0 },
    pointer: { active: false, x: 0, y: 0 },
    rotation: { x: 0, y: 0 },
    userControllingCamera: false,
    paused: false,
    fps: 0,
    gestureReady: false,
};

/** 运行时参数（面板直接改这里）。 */
export function defaultParams() {
    return {
        mode: 'heart',
        count: 0,               // 启动时按画质档填入
        size: CONFIG.particles.size,
        opacity: CONFIG.particles.opacity,
        float: CONFIG.particles.float,
        bpm: CONFIG.animation.bpm,
        pulse: CONFIG.animation.pulse,
        spin: CONFIG.animation.spin,
        pointerForce: CONFIG.animation.pointerForce,
        pointerRadius: CONFIG.animation.pointerRadius,
        spread: CONFIG.animation.spread,
        palette: 'rose',
        glow: 1.0,
        autoSpin: true,
        quality: 'auto',
    };
}

const params = new URLSearchParams(location.search);

export function getQuery() {
    return params;
}

/**
 * 选择画质档位并写入 CONFIG。
 * ?quality=high|medium|low 可强制指定，方便在低配机器上演示。
 */
export function applyQuality() {
    const forced = params.get('quality');
    const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
    const tier = valid ? forced : detectTier();
    const q = CONFIG.quality[tier];

    CONFIG.particles.count = q.count;
    CONFIG.particles.stars = q.stars;
    CONFIG.render = { pixelRatio: q.dpr };
    CONFIG.activeQuality = tier;

    return tier;
}

function detectTier() {
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 500;

    if (isTouch && (narrow || cores <= 4)) return 'low';
    if (isTouch || cores <= 4) return 'medium';
    return 'high';
}

/** 把配色写进 CSS 变量，背景与 HUD 一起换肤。 */
export function applyPaletteToCss(key) {
    const p = PALETTES[key] ?? PALETTES.rose;
    const root = document.documentElement.style;
    root.setProperty('--bg-1', p.bg1);
    root.setProperty('--bg-2', p.bg2);
    root.setProperty('--accent', p.accentCss);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.bg2);
}
