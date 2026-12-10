/**
 * GLSL 着色器。
 *
 * 所有形态（心形 / 星云 / 漩涡）都在顶点着色器里插值完成：
 * 每帧只更新几个 uniform，CPU 不碰顶点数据。
 */

export const heartVertexShader = /* glsl */ `
uniform float uTime;
uniform float uScatter;      // 0 = 心形，1 = 星云
uniform float uVortex;       // 0 = 心形，1 = 漩涡
uniform float uBeat;         // 心跳包络 0..1
uniform float uFloat;        // 漂浮幅度
uniform float uSize;
uniform float uPixelRatio;
uniform float uViewScale;   // 取景距离补偿，保证竖屏和横屏的点大小一致
uniform float uGlow;
uniform float uSpread;       // 星云 / 漩涡的整体半径倍率
uniform vec3  uPointer;      // 心形自身的局部坐标
uniform float uPointerForce;
uniform float uPointerRadius;
uniform vec3  uCore;
uniform vec3  uEdge;
uniform vec3  uAccent;

attribute vec3 aScatter;
attribute vec3 aVortex;
attribute vec3 aNormal;
attribute vec4 aSeed;        // x:随机 y:尺寸 z:相位 w:错峰延迟
attribute float aInner;      // 1 = 曲面点，0 = 体积内部点

varying vec3  vColor;
varying float vAlpha;

void main() {
    vec3 p = position;

    // 形态切换的错峰：每个粒子按 seed 延迟 0..0.5，形成一波一波的浪
    float delay = aSeed.w * 0.5;
    float sIn = smoothstep(delay, delay + 0.5, uScatter);
    float vIn = smoothstep(delay, delay + 0.5, uVortex);
    float spreadMix = clamp(sIn + vIn, 0.0, 1.0);

    // ---- 星云：缓慢自转的球壳 ----
    vec3 scat = aScatter;
    float sa = uTime * (0.045 + aSeed.x * 0.05);
    float sc = cos(sa), ss = sin(sa);
    scat.xz = vec2(scat.x * sc - scat.z * ss,
                   scat.x * ss + scat.z * sc);

    // ---- 漩涡：面向镜头的双臂旋涡 ----
    vec3 vort = aVortex;
    float va = uTime * (0.16 + aSeed.x * 0.22);
    float vc = cos(va), vs = sin(va);
    vort.xy = vec2(vort.x * vc - vort.y * vs,
                   vort.x * vs + vort.y * vc);

    p = mix(p, scat * uSpread, sIn);
    p = mix(p, vort * uSpread, vIn);

    // ---- 漂浮 ----
    float ph = aSeed.z * 6.2831853;
    float amp = (0.05 + 0.13 * uFloat) * (0.35 + aSeed.x);
    p += vec3(
        sin(uTime * 0.63 + ph),
        sin(uTime * 0.51 + ph * 1.7),
        cos(uTime * 0.57 + ph * 0.8)
    ) * amp;

    // ---- 心跳：只在心形形态下整体膨胀 ----
    float heartness = 1.0 - spreadMix;
    p *= 1.0 + uBeat * 0.055 * heartness;
    p.y *= 1.0 + uBeat * 0.018 * heartness;

    // ---- 指尖斥力：靠近指针的粒子被推开 ----
    vec3 d = p - uPointer;
    float dl = length(d) + 1e-4;
    float push = smoothstep(uPointerRadius, 0.0, dl) * uPointerForce;
    p += (d / dl) * push;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // ---- 点尺寸：透视衰减 + 心跳放大 ----
    float size = uSize * (0.45 + aSeed.y) * (1.0 + uBeat * 0.35) * mix(0.72, 1.0, aInner);
    size *= mix(1.0, 1.35, spreadMix);   // 散开后放大 sprite，否则稀疏到看不见
    float pointSize = size * uPixelRatio * uViewScale * (30.0 / max(1.0, -mv.z));
    gl_PointSize = clamp(pointSize, 0.6, 64.0);

    // ---- 边缘光：法线越背对视线越亮，形成金色勾边 ----
    vec3 vn = normalize(normalMatrix * aNormal);
    vec3 vd = normalize(-mv.xyz);
    float rim = pow(1.0 - abs(dot(vn, vd)), 2.0);
    float fres = mix(rim, 0.42, spreadMix);

    vec3 col = mix(uCore, uEdge, fres);
    col = mix(col, uAccent, step(0.9, aSeed.x) * 0.7 + spreadMix * 0.22);
    col = mix(col, uEdge, spreadMix * 0.12);
    col *= 0.55 + 0.85 * fres + uBeat * 0.45;
    col *= uGlow;

    // ---- 深度衰减：越靠后的粒子越暗，强化体积感 ----
    float depthT = clamp((-mv.z - 24.0) / 40.0, 0.0, 1.0);
    col *= mix(1.0, 0.7, depthT);

    vColor = col;
    vAlpha = (0.32 + 0.68 * fres) * (0.55 + 0.45 * aSeed.y) * mix(0.5, 1.0, aInner);
    vAlpha *= mix(1.0, 0.5, depthT);
    vAlpha *= mix(1.0, 1.15, spreadMix);
}
`;

export const heartFragmentShader = /* glsl */ `
uniform float uOpacity;

varying vec3  vColor;
varying float vAlpha;

void main() {
    // 圆点 sprite：中心实、边缘软，叠在一起自然形成光晕
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    float core = smoothstep(1.0, 0.35, d * 1.55);
    float halo = pow(max(0.0, 1.0 - d), 3.0);
    float a = (core * 0.85 + halo * 0.45) * vAlpha * uOpacity;

    vec3 col = vColor * (0.6 + 1.6 * core);
    gl_FragColor = vec4(col, a);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

export const starVertexShader = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
uniform float uViewScale;   // 取景距离补偿，保证竖屏和横屏的点大小一致

attribute float aSeed;

varying float vTwinkle;

void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;

    float size = 1.5 + aSeed * 3.2;
    gl_PointSize = clamp(size * uPixelRatio * (45.0 / max(1.0, -mv.z)), 0.8, 14.0);
    vTwinkle = 0.35 + 0.65 * abs(sin(uTime * 0.45 + aSeed * 31.4));
}
`;

export const starFragmentShader = /* glsl */ `
uniform vec3 uColor;

varying float vTwinkle;

void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    float a = pow(max(0.0, 1.0 - d), 3.0) * vTwinkle;
    gl_FragColor = vec4(uColor * (0.7 + vTwinkle * 0.6), a);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;
