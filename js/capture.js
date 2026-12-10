/**
 * 截图导出。
 *
 * WebGL 画布默认不保留绘制缓冲（preserveDrawingBuffer: false），
 * 所以必须在「同一帧渲染之后」立刻读像素 —— 先 stage.render() 再 drawImage。
 * 顺便把标题排版到图上，导出的图可以直接当壁纸。
 */

export async function capturePNG({ renderer, stage, title = 'Heartbeat' }) {
    // 1. 立即重绘一帧，保证 gl 画布里有内容
    stage.render();

    const gl = renderer.domElement;
    const w = gl.width;
    const h = gl.height;

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(gl, 0, 0, w, h);

    // 2. 右下压一层暗角，让文字有对比
    const grad = ctx.createLinearGradient(0, h * 0.62, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, h * 0.62, w, h * 0.38);

    // 3. 标题：金色渐变 + 细字距
    const fs = Math.max(18, Math.round(w / 26));
    const pad = Math.round(w / 32);

    const textGrad = ctx.createLinearGradient(pad, 0, pad + fs * 7, 0);
    textGrad.addColorStop(0, '#fff4e2');
    textGrad.addColorStop(0.5, '#f3cf9a');
    textGrad.addColorStop(1, '#c98f4e');

    ctx.font = `600 ${fs}px Cinzel, "Times New Roman", serif`;
    ctx.fillStyle = textGrad;
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = fs * 0.4;
    ctx.fillText(title.toUpperCase(), pad, h - pad - fs * 0.2);

    ctx.font = `400 ${Math.round(fs * 0.42)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.fillStyle = 'rgba(255, 240, 224, 0.72)';
    ctx.shadowBlur = 0;
    ctx.fillText('3D 粒子爱心 · THREE.JS + GLSL', pad, h - pad - fs * 1.5);

    // 4. 输出
    const blob = await new Promise((resolve) => cv.toBlob(resolve, 'image/png'));
    if (!blob) return null;

    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

    // iOS Safari 直接 a[download] 会失效，改成新标签页打开让用户长按保存
    if (/iPad|iPhone|iPod/.test(navigator.userAgent)) {
        window.open(url, '_blank');
    } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `heartbeat-${stamp}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    setTimeout(() => URL.revokeObjectURL(url), 8000);
    return { url, blob };
}
