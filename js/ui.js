/**
 * HUD 与参数面板。
 *
 * 面板不是写死的 HTML，而是按 schema 生成 —— 加一个参数只要多一行配置。
 * DOM 结构对齐 css/style.css 里已有的 .group / .row / .palettes / .toggle-row。
 */

import { PALETTES } from './config.js';

const MODE_LABEL = { heart: '心形', scatter: '星云', vortex: '漩涡' };
const GESTURE_LABEL = {
    none: '手势待命',
    open: '张开手掌 · 星云',
    fist: '握拳 · 心形',
    pinch: '捏合 · 漩涡',
    peace: '剪刀手 · 换色',
};

const INTRO_KEY = 'heartbeat:introed:v1';
const $ = (id) => document.getElementById(id);

export class Hud {
    constructor(opts) {
        this.params = opts.params;
        this.onParam = opts.onParam;
        this.onMode = opts.onMode;
        this.onAction = opts.onAction;

        this.el = {
            panel: $('panel'),
            panelBody: $('panel-body'),
            btnPanel: $('btn-panel'),
            btnPanelClose: $('btn-panel-close'),
            btnCamera: $('btn-camera'),
            btnSave: $('btn-save'),
            btnHelp: $('btn-help'),
            btnReset: $('btn-reset'),
            btnShot: $('btn-shot'),
            btnEnter: $('btn-enter'),
            intro: $('intro'),
            toast: $('toast'),
            modePill: $('mode-pill'),
            modeText: $('mode-text'),
            gestureText: $('gesture-text'),
            gesturePill: $('gesture-pill'),
            countText: $('count-text'),
            fps: $('fps'),
            camBubble: $('cam-bubble'),
            camLabel: document.querySelector('.cam-label'),
        };

        this.modeButtons = {};
        this.swatches = {};

        this._buildPanel();
        this._bindActions();
        this._bindKeys();

        this.setCount(this.params.count);
        this.setMode(this.params.mode);
        this.setPalette(this.params.palette);
        this._toastTimer = 0;
    }

    // ---------------------------------------------------------------- 面板

    _buildPanel() {
        const body = this.el.panelBody;
        body.innerHTML = '';
        body.append(
            this._groupMode(),
            this._groupPalette(),
            this._groupParticles(),
            this._groupAnimation(),
            this._groupInteraction()
        );
    }

    _group(title, hint = '') {
        const sec = document.createElement('section');
        sec.className = 'group';

        const head = document.createElement('div');
        head.className = 'group-title';
        const name = document.createElement('span');
        name.textContent = title;
        head.appendChild(name);
        if (hint) {
            const small = document.createElement('small');
            small.textContent = hint;
            head.appendChild(small);
        }

        sec.appendChild(head);
        return sec;
    }

    _groupMode() {
        const sec = this._group('形态', 'MODE');
        const seg = document.createElement('div');
        seg.className = 'seg';

        this.modeButtons = {};
        for (const [mode, label] of Object.entries(MODE_LABEL)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.dataset.mode = mode;
            b.addEventListener('click', () => this.onMode(mode));
            seg.appendChild(b);
            this.modeButtons[mode] = b;
        }

        sec.appendChild(seg);
        return sec;
    }

    _groupPalette() {
        const sec = this._group('配色', 'PALETTE');
        const row = document.createElement('div');
        row.className = 'palettes';

        this.swatches = {};
        for (const [key, p] of Object.entries(PALETTES)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'swatch';
            b.title = p.label;

            const dot = document.createElement('i');
            dot.style.background = `radial-gradient(circle at 32% 30%, #${p.edge.toString(16).padStart(6, '0')}, #${p.core.toString(16).padStart(6, '0')} 62%, #${p.accent.toString(16).padStart(6, '0')})`;

            const label = document.createElement('span');
            label.textContent = p.label;

            b.append(dot, label);
            b.addEventListener('click', () => this._setParam('palette', key));
            row.appendChild(b);
            this.swatches[key] = b;
        }

        sec.appendChild(row);
        return sec;
    }

    _groupParticles() {
        const sec = this._group('粒子', 'PARTICLES');
        sec.append(
            this._slider('数量', 'count', 2000, 40000, 1000, (v) => (v / 1000).toFixed(0) + 'k'),
            this._slider('尺寸', 'size', 1, 8, 0.1, (v) => v.toFixed(1)),
            this._slider('不透明度', 'opacity', 0.2, 1, 0.02, (v) => Math.round(v * 100) + '%'),
            this._slider('漂浮幅度', 'float', 0, 2, 0.05, (v) => v.toFixed(2)),
            this._slider('辉光强度', 'glow', 0.3, 2.2, 0.05, (v) => v.toFixed(2))
        );
        return sec;
    }

    _groupAnimation() {
        const sec = this._group('动画', 'ANIMATION');
        sec.append(
            this._slider('心率', 'bpm', 30, 150, 1, (v) => v + ' BPM'),
            this._slider('心跳强度', 'pulse', 0, 2, 0.05, (v) => v.toFixed(2)),
            this._slider('自转速度', 'spin', 0, 0.4, 0.005, (v) => v.toFixed(3)),
            this._toggle('自动旋转', 'autoSpin')
        );
        return sec;
    }

    _groupInteraction() {
        const sec = this._group('交互', 'INTERACTION');
        sec.append(
            this._slider('斥力强度', 'pointerForce', 0, 5, 0.1, (v) => v.toFixed(1)),
            this._slider('斥力半径', 'pointerRadius', 2, 16, 0.5, (v) => v.toFixed(1)),
            this._slider('星云半径', 'spread', 0.5, 1.9, 0.05, (v) => v.toFixed(2))
        );
        return sec;
    }

    _slider(label, key, min, max, step, fmt) {
        const row = document.createElement('div');
        row.className = 'row';

        const head = document.createElement('div');
        head.className = 'row-head';
        const name = document.createElement('span');
        name.textContent = label;
        const out = document.createElement('output');
        out.textContent = fmt(this.params[key]);
        head.append(name, out);

        const input = document.createElement('input');
        input.type = 'range';
        input.min = min;
        input.max = max;
        input.step = step;
        input.value = this.params[key];
        input.setAttribute('aria-label', label);
        input.addEventListener('input', () => {
            const v = parseFloat(input.value);
            out.textContent = fmt(v);
            this._setParam(key, v);
        });

        row.append(head, input);
        return row;
    }

    _toggle(label, key) {
        const row = document.createElement('label');
        row.className = 'toggle-row';

        const name = document.createElement('span');
        name.textContent = label;

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!this.params[key];
        input.addEventListener('change', () => this._setParam(key, input.checked));

        const knob = document.createElement('span');
        knob.className = 'toggle';

        row.append(name, input, knob);
        return row;
    }

    _setParam(key, value) {
        this.params[key] = value;
        this.onParam(key, value);
    }

    // ---------------------------------------------------------------- 动作

    _bindActions() {
        this.el.btnPanel.addEventListener('click', () => this.togglePanel());
        this.el.btnPanelClose.addEventListener('click', () => this.togglePanel(false));

        this.el.btnCamera.addEventListener('click', () => this.onAction('camera'));
        this.el.btnSave.addEventListener('click', () => this.onAction('save'));
        this.el.btnShot.addEventListener('click', () => this.onAction('save'));
        this.el.btnHelp.addEventListener('click', () => this.showIntro(true));
        this.el.btnReset.addEventListener('click', () => this.onAction('reset'));

        this.el.btnEnter.addEventListener('click', () => {
            this.showIntro(false);
            this.onAction('enter');
        });
    }

    _bindKeys() {
        window.addEventListener('keydown', (e) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;

            switch (e.key.toLowerCase()) {
                case 'h': this.toggleHud(); break;
                case 'p': this.togglePanel(); break;
                case 'r': this.onAction('reset'); break;
                case 's': this.onAction('save'); break;
                case 'c': this.onAction('camera'); break;
                case '1': this.onMode('heart'); break;
                case '2': this.onMode('scatter'); break;
                case '3': this.onMode('vortex'); break;
                case ' ':
                    e.preventDefault();
                    this.onAction('pause');
                    break;
                default: break;
            }
        });
    }

    /** 初始状态：窄屏默认收起，避免遮住爱心。 */
    initPanelOpen() {
        const wide = window.matchMedia('(min-width: 861px)').matches;
        this.togglePanel(wide);
    }

    togglePanel(force) {
        const open = force ?? !this.el.panel.classList.contains('is-open');
        this.el.panel.classList.toggle('is-open', open);
        this.el.btnPanel.setAttribute('aria-expanded', String(open));
    }

    toggleHud(force) {
        const hidden = force ?? !document.body.classList.contains('ui-hidden');
        document.body.classList.toggle('ui-hidden', hidden);
    }

    // ---------------------------------------------------------------- 状态展示

    setMode(mode) {
        this.params.mode = mode;
        this.el.modeText.textContent = MODE_LABEL[mode] ?? mode;
        this.el.modePill.dataset.mode = mode;
        for (const [k, btn] of Object.entries(this.modeButtons)) {
            btn.classList.toggle('is-active', k === mode);
        }
    }

    setPalette(key) {
        this.params.palette = key;
        for (const [k, b] of Object.entries(this.swatches)) {
            b.classList.toggle('is-active', k === key);
        }
    }

    setCount(n) {
        this.el.countText.textContent = Number(n).toLocaleString('zh-CN');
    }

    setFps(v) {
        this.el.fps.textContent = String(Math.round(v));
    }

    /** status: loading | ready | error | off */
    setGesture(status, message) {
        const pill = this.el.gesturePill;
        pill.classList.toggle('is-live', status === 'ready' || status === 'loading');
        pill.classList.toggle('is-error', status === 'error');
        this.el.gestureText.textContent = message || '手势待命';
        pill.dataset.state = status;
    }

    setGestureName(name) {
        if (this.el.gesturePill.dataset.state !== 'ready') return;
        this.el.gestureText.textContent = GESTURE_LABEL[name] ?? '摄像头已开启';
    }

    setCameraOnline(online) {
        this.el.camBubble.classList.toggle('is-off', !online);
        this.el.btnCamera.classList.toggle('is-active', online);
        if (this.el.camLabel) this.el.camLabel.textContent = online ? 'LIVE' : 'CAM';
    }

    toast(msg, kind = 'info') {
        const el = this.el.toast;
        el.textContent = msg;
        el.dataset.kind = kind;
        el.classList.add('is-show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => el.classList.remove('is-show'), 2400);
    }

    showIntro(show) {
        this.el.intro.hidden = !show;
        if (show) requestAnimationFrame(() => this.el.intro.classList.add('is-on'));
        else this.el.intro.classList.remove('is-on');
    }

    /** 首次访问才弹引导；?intro=0 / ?intro=1 可强制。 */
    introSeen() {
        const q = new URLSearchParams(location.search).get('intro');
        if (q === '0') return true;
        if (q === '1') return false;
        try { return localStorage.getItem(INTRO_KEY) === '1'; } catch { return true; }
    }

    /** 把整套参数同步回控件（重置时用）：直接重建面板最省事。 */
    syncControls() {
        this._buildPanel();
        this.setMode(this.params.mode);
        this.setPalette(this.params.palette);
        this.setCount(this.params.count);
    }
}
