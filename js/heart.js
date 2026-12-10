/**
 * 爱心粒子场。
 *
 * 几何只在建立/重建时算一次，之后每帧只改 uniform，所以 CPU 成本恒定。
 * 曲面用的是经典隐式心形方程：
 *   (x² + 9/4·y² + z² − 1)³ − x²·z³ − 9/80·y²·z³ = 0
 * 用「从原点射出射线 + 二分求根」采样，法线用梯度，得到均匀分布的曲面点。
 */

import * as THREE from 'three';
import { CONFIG, PALETTES, STATE } from './config.js';
import {
    heartVertexShader,
    heartFragmentShader,
    starVertexShader,
    starFragmentShader,
} from './shaders.js';

const TAU = Math.PI * 2;

function heartF(x, y, z) {
    const q = x * x + 2.25 * y * y + z * z - 1;
    return q * q * q - x * x * z * z * z - 0.1125 * y * y * z * z * z;
}

function heartGrad(x, y, z, out) {
    const q = x * x + 2.25 * y * y + z * z - 1;
    const q2 = q * q;
    out.set(
        6 * x * q2 - 2 * x * z * z * z,
        13.5 * y * q2 - 0.225 * y * z * z * z,
        6 * z * q2 - 3 * x * x * z * z - 0.3375 * y * y * z * z
    );
    return out;
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * 沿单位方向 dir 从原点二分求第一次穿出曲面的距离。
 * F(0) = −1 < 0 在内部，t = 2.2 时任何方向都在外部。
 */
function traceHeart(dirX, dirY, dirZ) {
    let lo = 0.0;
    let hi = 2.2;
    for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) * 0.5;
        if (heartF(dirX * mid, dirY * mid, dirZ * mid) < 0) lo = mid;
        else hi = mid;
    }
    return (lo + hi) * 0.5;
}

/** 球面均匀随机方向。 */
function randomDir(out) {
    let x, y, z, d2;
    do {
        x = Math.random() * 2 - 1;
        y = Math.random() * 2 - 1;
        z = Math.random() * 2 - 1;
        d2 = x * x + y * y + z * z;
    } while (d2 > 1 || d2 < 1e-6);
    const inv = 1 / Math.sqrt(d2);
    out.set(x * inv, y * inv, z * inv);
    return out;
}

/** 近似正态分布，用在漩涡的厚度与臂宽上。 */
function gauss() {
    return (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;
}

export class HeartField {
    constructor(count) {
        this.group = new THREE.Group();
        this.count = 0;
        this.time = 0;
        this.scatter = 0;
        this.vortex = 0;

        this.uniforms = {
            uTime: { value: 0 },
            uScatter: { value: 0 },
            uVortex: { value: 0 },
            uBeat: { value: 0 },
            uFloat: { value: CONFIG.particles.float },
            uSize: { value: CONFIG.particles.size },
            uPixelRatio: { value: 1 },
            uViewScale: { value: 1 },
            uGlow: { value: 1 },
            uSpread: { value: CONFIG.animation.spread },
            uOpacity: { value: CONFIG.particles.opacity },
            uPointer: { value: new THREE.Vector3(0, 0, 0) },
            uPointerForce: { value: 0 },
            uPointerRadius: { value: CONFIG.animation.pointerRadius },
            uCore: { value: new THREE.Color(PALETTES.rose.core) },
            uEdge: { value: new THREE.Color(PALETTES.rose.edge) },
            uAccent: { value: new THREE.Color(PALETTES.rose.accent) },
        };

        this.material = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            vertexShader: heartVertexShader,
            fragmentShader: heartFragmentShader,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: THREE.AdditiveBlending,
        });

        this.geometry = null;
        this.points = new THREE.Points(new THREE.BufferGeometry(), this.material);
        this.points.frustumCulled = false;
        this.group.add(this.points);

        this.build(count);
    }

    /** 重新生成 count 个粒子（改数量 / 换设备时调用）。 */
    build(count) {
        const S = CONFIG.heart.scale;
        const lift = CONFIG.heart.lift;
        const n = Math.max(200, Math.floor(count));

        const positions = new Float32Array(n * 3);
        const normals = new Float32Array(n * 3);
        const scatter = new Float32Array(n * 3);
        const vortex = new Float32Array(n * 3);
        const seeds = new Float32Array(n * 4);
        const inner = new Float32Array(n);

        const dir = new THREE.Vector3();

        for (let i = 0; i < n; i++) {
            const i3 = i * 3;

            // ---- 1. 曲面点：拒绝采样做面积加权，让大小面密度接近 ----
            let t = 0;
            let ok = false;
            for (let attempt = 0; attempt < 40; attempt++) {
                randomDir(dir);
                t = traceHeart(dir.x, dir.y, dir.z);
                const accept = Math.min(1, t * t * 1.15);
                if (Math.random() < accept) { ok = true; break; }
            }
            if (!ok) {
                randomDir(dir);
                t = traceHeart(dir.x, dir.y, dir.z);
            }

            // 25% 的粒子塞进体积内部，形成有厚度的「肉感」
            const interior = Math.random() < 0.16;
            const shrink = interior ? 0.34 + Math.pow(Math.random(), 0.7) * 0.56 : 1.0;
            const tt = t * shrink * (1 + (Math.random() - 0.5) * 0.015);

            const hx = dir.x * tt;
            const hy = dir.y * tt;
            const hz = dir.z * tt;

            // 法线：曲面点用梯度（更平滑），内部点也用梯度取朝向
            heartGrad(hx, hy, hz, _n).normalize();
            if (_n.dot(dir) < 0) _n.negate();

            // 隐式坐标 (x, y, z) → 世界 (x, z, y)，让爱心直立、厚度落在 Z 轴
            positions[i3] = hx * S;
            positions[i3 + 1] = (hz + lift) * S;
            positions[i3 + 2] = hy * S;

            normals[i3] = _n.x;
            normals[i3 + 1] = _n.z;
            normals[i3 + 2] = _n.y;

            // ---- 2. 星云位置：球壳 + 上下压扁 ----
            randomDir(dir);
            const radius = 4 + Math.pow(Math.random(), 0.65) * 11;
            scatter[i3] = dir.x * radius;
            scatter[i3 + 1] = dir.y * radius * 0.78;
            scatter[i3 + 2] = dir.z * radius;

            // ---- 3. 漩涡位置：两条旋臂的扁盘 ----
            const vr = 3 + Math.pow(Math.random(), 0.7) * 13;
            const arm = (i % 2) * Math.PI;
            const angle = arm + vr * 0.42 + gauss() * 0.45;
            vortex[i3] = Math.cos(angle) * vr;
            vortex[i3 + 1] = Math.sin(angle) * vr * 0.68;
            vortex[i3 + 2] = gauss() * (0.5 + vr * 0.05);

            // ---- 4. 随机种子 + 内外标记 ----
            seeds[i * 4] = Math.random();
            seeds[i * 4 + 1] = Math.random();
            seeds[i * 4 + 2] = Math.random();
            seeds[i * 4 + 3] = Math.random();
            inner[i] = interior ? 0 : 1;
        }

        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setAttribute('aNormal', new THREE.BufferAttribute(normals, 3));
        geom.setAttribute('aScatter', new THREE.BufferAttribute(scatter, 3));
        geom.setAttribute('aVortex', new THREE.BufferAttribute(vortex, 3));
        geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
        geom.setAttribute('aInner', new THREE.BufferAttribute(inner, 1));

        // 包围球给个上限，虽然关掉了视锥剔除，但别的工具会读
        geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 60);

        this.points.geometry.dispose();
        this.points.geometry = geom;
        this.geometry = geom;
        this.count = n;

        return n;
    }

    /** 指尖位置（世界坐标）→ 爱心局部坐标。 */
    setPointerLocal(vec) {
        this.uniforms.uPointer.value.copy(vec);
    }

    setPointerForce(v) {
        this.uniforms.uPointerForce.value = v;
    }

    setPixelRatio(r) {
        this.uniforms.uPixelRatio.value = r;
    }

    /** 取景距离补偿：竖屏机位更远时把点放大，保持视觉密度一致。 */
    setViewScale(v) {
        this.uniforms.uViewScale.value = v;
    }

    /** 换配色。 */
    applyPalette(key) {
        const p = PALETTES[key] ?? PALETTES.rose;
        this.uniforms.uCore.value.setHex(p.core);
        this.uniforms.uEdge.value.setHex(p.edge);
        this.uniforms.uAccent.value.setHex(p.accent);
    }

    /** 每帧更新：形态插值、心跳包络、自动旋转。 */
    /** 直接跳到某个形态（URL 预设/screenshot 用），不做过渡动画。 */
    snapMode(mode) {
        this.scatter = mode === 'scatter' ? 1 : 0;
        this.vortex = mode === 'vortex' ? 1 : 0;
    }

    update(dt, params) {
        this.time += dt;
        const u = this.uniforms;

        // 形态目标 + 平滑过渡（星云与漩涡互斥）
        const targetScatter = STATE.mode === 'scatter' ? 1 : 0;
        const targetVortex = STATE.mode === 'vortex' ? 1 : 0;
        this.scatter += (targetScatter - this.scatter) * Math.min(1, dt * 2.2);
        this.vortex += (targetVortex - this.vortex) * Math.min(1, dt * 2.4);

        u.uTime.value = this.time;
        u.uScatter.value = this.scatter;
        u.uVortex.value = this.vortex;
        u.uSize.value = params.size;
        u.uOpacity.value = params.opacity;
        u.uFloat.value = params.float;
        u.uGlow.value = params.glow;
        u.uSpread.value = params.spread;
        u.uPointerForce.value = STATE.pointer.active ? params.pointerForce : 0;
        u.uPointerRadius.value = params.pointerRadius;
        // 心跳包络 + 一层很轻的呼吸，避免两次搏动之间完全静止
        const beat = heartbeat(this.time, params.bpm) * params.pulse;
        u.uBeat.value = beat + Math.sin(this.time * 0.8) * 0.06;

        if (params.autoSpin && !STATE.hand.detected) STATE.rotation.y += dt * params.spin;

        this.group.rotation.x = STATE.rotation.x;
        this.group.rotation.y = STATE.rotation.y;
    }

    dispose() {
        this.geometry?.dispose();
        this.material.dispose();
    }
}

/**
 * 双联心跳包络：lub（强）— dub（弱）— 静息。
 * 用高斯脉冲叠加，周期内自然衰减，不会像 sin 那样机械。
 */
export function heartbeat(time, bpm) {
    const period = 60 / Math.max(20, bpm);
    const phase = (time % period) / period;

    const lub = Math.exp(-Math.pow((phase - 0.08) / 0.045, 2));
    const dub = Math.exp(-Math.pow((phase - 0.26) / 0.055, 2)) * 0.62;
    return Math.min(1.6, lub + dub);
}

/** 背景星空：一个 Points，缓慢闪烁，给爱心一个空间参考。 */
export function createStars(count) {
    const n = Math.max(50, Math.floor(count));
    const positions = new Float32Array(n * 3);
    const seeds = new Float32Array(n);

    for (let i = 0; i < n; i++) {
        const r = 55 + Math.random() * 75;
        randomDir(_p);
        positions[i * 3] = _p.x * r;
        positions[i * 3 + 1] = _p.y * r * 0.85;
        positions[i * 3 + 2] = _p.z * r;
        seeds[i] = Math.random();
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const material = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: 1 },
            uViewScale: { value: 1 },
            uColor: { value: new THREE.Color(0xffe6cf) },
        },
        vertexShader: starVertexShader,
        fragmentShader: starFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geom, material);
    points.frustumCulled = false;
    points.renderOrder = -1;

    return {
        points,
        material,
        setPixelRatio(r) { material.uniforms.uPixelRatio.value = r; },
        update(t) { material.uniforms.uTime.value = t; },
    };
}

export { TAU };
