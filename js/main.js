/**
 * 入口：装配场景、粒子、HUD、手势，然后跑主循环。
 *
 * 启动顺序刻意安排成「先出画面，再连摄像头」：
 * 摄像头/模型都是异步且可能失败的，不能挡住第一帧。
 */

import * as THREE from 'three';
import {
    CONFIG,
    STATE,
    PALETTES,
    applyQuality,
    applyPaletteToCss,
    defaultParams,
    getQuery,
} from './config.js';
import { Stage } from './scene.js';
import { HeartField, createStars, heartbeat } from './heart.js';
import { Hud } from './ui.js';
import { GestureController } from './gestures.js';
import { capturePNG } from './capture.js';

const query = getQuery();
const paletteKeys = Object.keys(PALETTES);

const tier = applyQuality();

const params = defaultParams();
params.quality = tier;
params.count = CONFIG.particles.count;

// ?count=8000 方便在低配设备上快速试
{
    const forcedCount = parseInt(query.get('count'), 10);
    if (Number.isFinite(forcedCount)) {
        params.count = THREE.MathUtils.clamp(forcedCount, 500, 200000);
    }
    const qMode = query.get('mode');
    if (qMode && ['heart', 'scatter', 'vortex'].includes(qMode)) params.mode = qMode;
    const qPalette = query.get('palette');
    if (qPalette && Object.prototype.hasOwnProperty.call(PALETTES, qPalette)) {
        params.palette = qPalette;
    }
    if (query.get('ui') === '0') document.body.classList.add('ui-hidden');
}

// ---------------------------------------------------------------- 场景

const container = document.getElementById('canvas-container');
const stage = new Stage(container);

const heart = new HeartField(params.count);
heart.applyPalette(params.palette);
if (query.get('mode')) heart.snapMode(params.mode);
stage.scene.add(heart.group);

const stars = createStars(CONFIG.particles.stars);
stage.scene.add(stars.points);

applyPaletteToCss(params.palette);
stage.setBackground(params.palette);
STATE.mode = params.mode;

// ---------------------------------------------------------------- HUD

const hud = new Hud({
    params,
    onParam: handleParam,
    onMode: setMode,
    onAction: handleAction,
});
hud.setMode(params.mode);
hud.setCount(heart.count);
hud.initPanelOpen();

// ---------------------------------------------------------------- 手势

const gesture = new GestureController({
    video: document.getElementById('webcam'),
    overlay: document.getElementById('landmark-overlay'),
    onEvent: (e) => {
        if (e.type === 'mode') setMode(e.mode);
        else if (e.type === 'palette') cyclePalette();
    },
    onState: (s) => {
        hud.setGesture(s.status, s.message);
        if (s.status === 'ready') hud.setCameraOnline(true);
        if (s.status === 'off') hud.setCameraOnline(false);
    },
});

// ---------------------------------------------------------------- 交互

const pointerNdc = new THREE.Vector2(0, 0);
let pointerIdleTimer = 0;

function onPointerMove(e) {
    pointerNdc.set(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
    );
    STATE.pointer.active = true;
    STATE.pointer.x = pointerNdc.x;
    STATE.pointer.y = pointerNdc.y;

    clearTimeout(pointerIdleTimer);
    pointerIdleTimer = setTimeout(() => { STATE.pointer.active = false; }, 2200);
}

window.addEventListener('pointermove', onPointerMove, { passive: true });
window.addEventListener('pointerdown', onPointerMove, { passive: true });
window.addEventListener('pointerleave', () => { STATE.pointer.active = false; });

// ---------------------------------------------------------------- 参数联动

let rebuildTimer = 0;

function handleParam(key, value) {
    if (key === 'count') {
        hud.setCount(value);
        clearTimeout(rebuildTimer);
        rebuildTimer = setTimeout(() => {
            const n = heart.build(value);
            hud.setCount(n);
            hud.toast(`已重建 ${n.toLocaleString('zh-CN')} 个粒子`);
        }, 220);
    } else if (key === 'palette') {
        heart.applyPalette(value);
        applyPaletteToCss(value);
        stage.setBackground(value);
        hud.setPalette(value);
    }
}

function setMode(mode) {
    if (!['heart', 'scatter', 'vortex'].includes(mode)) return;
    STATE.mode = mode;
    params.mode = mode;
    hud.setMode(mode);

    const msg = { heart: '❤ 心形', scatter: '✦ 玫瑰星云', vortex: '✧ 金色漩涡' }[mode];
    hud.toast(msg);
}

function cyclePalette() {
    const i = paletteKeys.indexOf(params.palette);
    const next = paletteKeys[(i + 1) % paletteKeys.length];
    handleParam('palette', next);
    hud.toast('配色 · ' + PALETTES[next].label);
}

// ---------------------------------------------------------------- 动作

let capturing = false;

async function handleAction(action) {
    switch (action) {
        case 'camera':
            await toggleCamera();
            break;
        case 'save':
            if (capturing) return;
            capturing = true;
            try {
                const out = await capturePNG({ renderer: stage.renderer, stage });
                hud.toast(out ? '画面已保存' : '保存失败，请重试', out ? 'info' : 'warn');
            } catch (err) {
                console.warn('[capture]', err);
                hud.toast('保存失败: ' + (err?.message ?? err), 'warn');
            } finally {
                capturing = false;
            }
            break;
        case 'reset':
            resetAll();
            break;
        case 'pause':
            STATE.paused = !STATE.paused;
            document.body.classList.toggle('is-paused', STATE.paused);
            hud.toast(STATE.paused ? '已暂停' : '继续');
            break;
        case 'enter':
            if (CONFIG.gestures.autoStart && query.get('gesture') !== 'off') {
                toggleCamera().catch(() => { });
            }
            break;
        default:
            break;
    }
}

function resetAll() {
    const fresh = defaultParams();
    fresh.quality = params.quality;
    fresh.count = CONFIG.particles.count;
    Object.assign(params, fresh);

    STATE.rotation.x = 0;
    STATE.rotation.y = 0;
    STATE.mode = 'heart';
    STATE.paused = false;
    document.body.classList.remove('is-paused');

    heart.applyPalette(params.palette);
    applyPaletteToCss(params.palette);
    stage.setBackground(params.palette);
    heart.build(params.count);

    hud.syncControls();
    hud.setCount(heart.count);
    stage.resetCamera();
    hud.toast('已恢复默认');
}

async function toggleCamera() {
    if (gesture.running) {
        gesture.stop();
        return;
    }
    try {
        hud.setGesture('loading', '正在启动…');
        await gesture.start();
    } catch (err) {
        const reason = friendlyCameraError(err);
        hud.setGesture('error', reason);
        hud.toast(reason, 'warn');
        hud.setCameraOnline(false);
        console.warn('[gesture] 启动失败', err);
    }
}

function friendlyCameraError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError') return '摄像头权限被拒绝';
    if (name === 'NotFoundError') return '未找到摄像头';
    if (name === 'NotReadableError') return '摄像头被其他程序占用';
    if (err?.message?.includes('模型')) return '手势模型加载失败（需联网）';
    return '手势不可用，已切回鼠标';
}

// ---------------------------------------------------------------- 自适应

let resizeTimer = 0;
function requestResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
        const dpr = stage.resize();
        heart.setPixelRatio(dpr);
        heart.setViewScale(stage.fitDistance() / CONFIG.camera.distance);
        stars.setPixelRatio(dpr);
    }, 120);
}

window.addEventListener('resize', requestResize);
window.addEventListener('orientationchange', requestResize);

const dpr0 = stage.resize();
heart.setViewScale(stage.fitDistance() / CONFIG.camera.distance);
heart.setPixelRatio(dpr0);
stars.setPixelRatio(dpr0);

// ---------------------------------------------------------------- 主循环

const clock = new THREE.Clock();
const pointerWorld = new THREE.Vector3();
let fpsFrames = 0;
let fpsTime = 0;
let lastGesture = 'none';
let elapsed = 0;

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(0.05, clock.getDelta());
    elapsed += dt;

    // 1. 手势状态 → 指针 / 旋转
    gesture.update(dt);

    if (STATE.hand.detected) {
        STATE.rotation.y += dt * STATE.hand.x * 1.5;
        STATE.rotation.x += (-STATE.hand.y * 0.3 - STATE.rotation.x) * Math.min(1, dt * 3);
    }

    // 2. 粒子
    if (!STATE.paused) heart.update(dt, params);
    stars.update(elapsed);

    // 3. 指尖斥力：屏幕 NDC → 世界 → 爱心局部坐标
    if (STATE.pointer.active) {
        heart.group.updateMatrixWorld();
        pointerWorld.copy(stage.pointerToWorld(STATE.pointer.x, STATE.pointer.y, 2.5));
        heart.setPointerLocal(heart.group.worldToLocal(pointerWorld));
    }

    // 4. 相机与渲染
    stage.updateBackground(elapsed);
    stage.controls.update();
    stage.render();

    // 5. 状态栏
    if (gesture.currentGesture !== lastGesture) {
        lastGesture = gesture.currentGesture;
        hud.setGestureName(lastGesture);
    }

    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
        const fps = fpsFrames / fpsTime;
        STATE.fps = fps;
        hud.setFps(fps);
        fpsFrames = 0;
        fpsTime = 0;
    }
}

// ---------------------------------------------------------------- 启动

hud.setGesture('off', '手势待命');
if (!hud.introSeen()) {
    hud.showIntro(true);
}

// 调试用：跳过 0.9s 的场景淡入，便于截图/录屏（?nofade=1）
if (query.get('nofade')) {
    const st = document.getElementById('stage');
    st.style.transition = 'none';
    st.style.opacity = '1';
    document.body.classList.remove('booting');
}

requestAnimationFrame(() => {
    animate();
    // 先给一帧，再撤掉 loading 态，避免露出空场景
    setTimeout(() => document.body.classList.remove('booting'), 260);
});

// 调试入口：控制台里可直接改
window.heartbeat = {
    CONFIG, STATE, params, stage, heart, hud, gesture,
    setMode, cyclePalette, capture: () => handleAction('save'),
    beat: (t = elapsed) => heartbeat(t, params.bpm),
};
