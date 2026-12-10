/**
 * 场景、相机、渲染器与后期。
 *
 * 高画质用 UnrealBloom 做真实的泛光；中低画质直接渲染，
 * 靠粒子自带的 additive 光晕维持观感，省掉一整条后期链路。
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG, STATE, PALETTES } from './config.js';

const HEART_RADIUS = 10.4;

const bgVertexShader = /* glsl */ `
varying vec3 vDir;

void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const bgFragmentShader = /* glsl */ `
uniform vec3  uTop;
uniform vec3  uBottom;
uniform vec3  uGlow;
uniform float uTime;

varying vec3 vDir;

void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);

    // 上下渐变 + 极轻微的暗角
    vec3 col = mix(uBottom, uTop, pow(h, 1.5));

    // 爱心背后的柔光，随时间缓慢游动，避免背景死板
    vec3 glowDir = normalize(vec3(sin(uTime * 0.09) * 0.3, 0.05, -1.0));
    float g = pow(max(0.0, dot(d, glowDir)), 6.0);
    col += uGlow * g;

    // 暗角：四周压暗，把视线收回中心
    float vig = smoothstep(1.35, 0.15, length(d.xy));
    col *= 0.45 + 0.55 * vig;

    gl_FragColor = vec4(col, 1.0);
}
`;

export class Stage {
    constructor(container) {
        this.container = container;

        this.scene = new THREE.Scene();

        this.camera = new THREE.PerspectiveCamera(
            CONFIG.camera.fov,
            1,
            0.1,
            600
        );

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
        });
        this.renderer.setClearColor(0x050208, 1);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;

        const canvas = this.renderer.domElement;
        canvas.setAttribute('aria-label', '3D 爱心粒子画布');
        container.appendChild(canvas);

        // ---- 轨道控制：鼠标拖拽 / 滚轮 / 单指旋转 ----
        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.055;
        this.controls.enablePan = false;
        this.controls.rotateSpeed = 0.62;
        this.controls.zoomSpeed = 0.7;
        this.controls.minDistance = CONFIG.camera.minDistance;
        this.controls.maxDistance = CONFIG.camera.maxDistance;
        this.controls.minPolarAngle = 0.32;
        this.controls.maxPolarAngle = Math.PI - 0.32;
        this.controls.target.set(0, 0.4, 0);
        this.controls.addEventListener('start', () => { STATE.userControllingCamera = true; });
        this.controls.addEventListener('end', () => { STATE.userControllingCamera = false; });

        // ---- 后期 ----
        this.useBloom = CONFIG.activeQuality === 'high';
        if (this.useBloom) {
            this.composer = new EffectComposer(this.renderer);
            this.composer.addPass(new RenderPass(this.scene, this.camera));

            this.bloom = new UnrealBloomPass(
                new THREE.Vector2(1, 1),
                0.55,   // strength
                0.55,   // radius
                0.6     // threshold
            );
            this.composer.addPass(this.bloom);
            this.composer.addPass(new OutputPass());
        }

        // 相机丢失时给出可读提示，而不是白屏
        canvas.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            window.__fatal?.('WebGL 上下文丢失，请刷新页面重试。');
        });

        this._buildBackground();

        // 初始机位：略微俯视，让心形厚度可见
        this.camera.position.set(0, 0.4 + 4.8, 40);
        this.resize();
    }

    /**
     * 背景球：把渐变与柔光画进场景，而不是依赖 CSS。
     * 这样开启/关闭后期（画家路径不同）时背景始终一致。
     */
    _buildBackground() {
        this.bgUniforms = {
            uTop: { value: new THREE.Color(0x120616) },
            uBottom: { value: new THREE.Color(0x030104) },
            uGlow: { value: new THREE.Color(0xff2f6b) },
            uTime: { value: 0 },
        };

        const material = new THREE.ShaderMaterial({
            uniforms: this.bgUniforms,
            vertexShader: bgVertexShader,
            fragmentShader: bgFragmentShader,
            side: THREE.BackSide,
            depthWrite: false,
            depthTest: false,
        });

        this.bgMesh = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 20), material);
        this.bgMesh.renderOrder = -100;
        this.bgMesh.frustumCulled = false;
        this.bgMesh.matrixAutoUpdate = false;
        this.scene.add(this.bgMesh);
    }

    /** 换肤：背景跟着配色走。 */
    setBackground(key) {
        const p = PALETTES[key] ?? PALETTES.rose;
        this.bgUniforms.uTop.value.set(p.bg1).multiplyScalar(0.30);
        this.bgUniforms.uBottom.value.set(p.bg2).multiplyScalar(0.7);
        this.bgUniforms.uGlow.value.set(p.accentCss).multiplyScalar(0.05);
    }

    updateBackground(t) {
        this.bgUniforms.uTime.value = t;
    }

    /** 按视口宽高比取「横竖都不裁切」的机位距离。 */
    fitDistance() {
        const vFov = THREE.MathUtils.degToRad(CONFIG.camera.fov);
        const aspect = this.camera.aspect || 1;
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
        const minFov = Math.min(vFov, hFov);
        return (HEART_RADIUS / Math.sin(minFov / 2)) * 1.18;
    }

    /** 视口变化：更新尺寸、DPR、后期分辨率。 */
    resize() {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.render?.pixelRatio ?? 2);

        this.camera.aspect = w / h;

        // 竖屏时把机位拉远，保证爱心完整落在画面里；
        // 用户自己拉远过就不动他，只在他拉得太近时补到合适距离
        const d = this.fitDistance();
        const dir = this.camera.position.clone().sub(this.controls.target);
        if (dir.lengthSq() < 1e-4) dir.set(0, 0.12, 1);
        const cur = this._fitted ? dir.length() : 0;
        dir.normalize().multiplyScalar(Math.max(d, cur));
        this.camera.position.copy(this.controls.target).add(dir);
        this._fitted = true;

        this.camera.updateProjectionMatrix();
        this.controls.minDistance = Math.min(CONFIG.camera.minDistance, d * 0.55);
        this.controls.maxDistance = Math.max(CONFIG.camera.maxDistance, d * 2.2);

        this.renderer.setPixelRatio(dpr);
        this.renderer.setSize(w, h, false);
        this.composer?.setPixelRatio(dpr);
        this.composer?.setSize(w, h);

        return dpr;
    }

    /** 把相机放回默认机位。 */
    resetCamera() {
        const d = this.fitDistance();
        this.controls.target.set(0, 0.4, 0);
        this.camera.position.set(0, 0.4 + d * 0.06, d);
        this.camera.lookAt(this.controls.target);
        this.controls.update();
    }

    render() {
        if (this.composer) this.composer.render();
        else this.renderer.render(this.scene, this.camera);
    }

    /** 指针 NDC → 相机前方某个深度的世界坐标（用于指尖斥力）。 */
    pointerToWorld(ndcX, ndcY, depth = 0) {
        const v = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(this.camera);
        const dir = v.sub(this.camera.position).normalize();
        const dist = this.camera.position.distanceTo(this.controls.target) + depth;
        return this.camera.position.clone().add(dir.multiplyScalar(dist));
    }
}
