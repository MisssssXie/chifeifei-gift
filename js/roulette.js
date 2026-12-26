/**
 * 1. ImperialRoulette — 半出血大輪盤，指針在右側三點鐘方向，停下時名字剛好是正的
 * 2. ConfettiBurst — 開獎時噴出的注音與紙片
 */
import { audio } from './audio.js';

const TWO_PI = Math.PI * 2;
const POINTER_ANGLE = 0;
const FONT = '"GoRound", "Chiron GoRound TC", "PingFang TC", sans-serif';
// 深色模式用藍黑，跟夜間底色一致
const night = matchMedia('(prefers-color-scheme: dark)');
let INK = night.matches ? '#12143a' : '#2a0a12';
night.addEventListener('change', () => { INK = night.matches ? '#12143a' : '#2a0a12'; });
const SLICES = ['#ff9fcb', '#ffc91f', '#ffffff'];

const sliceColor = (i, n) => (n > 1 && i === n - 1 && i % 3 === 0 ? INK : SLICES[i % 3]);

export class ImperialRoulette {
  constructor(canvas, pointerEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pointerEl = pointerEl;
    this.items = [];
    this.rotation = 0;
    this.spinning = false;
    this.highlightIndex = -1;
    this._tickTimeout = null;
    document.fonts?.ready.then(() => this.draw());
  }

  setItems(items, preserveHighlight = false) {
    this.items = Array.isArray(items) ? [...items] : [];
    if (!preserveHighlight) {
      this.highlightIndex = -1;
      // 待機時讓第一格正對指針，名字就是水平的
      if (this.items.length && !this.spinning) this.rotation = -Math.PI / this.items.length;
    }
    // 名字可能含本地字型未收錄的字，先載入再重畫
    const names = this.items.map((x) => x.giverName).join('');
    document.fonts?.load(`900 40px ${FONT}`, names || '肥').then(() => this.draw()).catch(() => {});
    this.draw();
  }

  isSpinning() {
    return this.spinning;
  }

  /** 轉動並停在隨機一位未開獎的送禮者 */
  spin() {
    if (this.spinning || this.items.length === 0) return Promise.resolve(null);
    this.spinning = true;
    this.highlightIndex = -1;

    const count = this.items.length;
    const slice = TWO_PI / count;
    const winnerIndex = Math.floor(Math.random() * count);
    const jitter = (Math.random() - 0.5) * slice * 0.52;
    const center = winnerIndex * slice + slice / 2 + jitter;
    const mod = (v) => ((v % TWO_PI) + TWO_PI) % TWO_PI;

    let delta = mod(POINTER_ANGLE - center) - mod(this.rotation);
    if (delta < 0) delta += TWO_PI;

    const start = this.rotation;
    const total = (6 + Math.floor(Math.random() * 3)) * TWO_PI + delta;
    const settle = jitter; // 停下後再把名字微調到正中央
    const duration = count === 1 ? 2200 : 5200;
    const t0 = performance.now();
    let lastPeg = Math.floor(mod(POINTER_ANGLE - start) / slice);

    return new Promise((resolve) => {
      const step = (now) => {
        const t = Math.min(1, (now - t0) / duration);
        this.rotation = start + total * (1 - Math.pow(1 - t, 4.2));

        const peg = Math.floor(mod(POINTER_ANGLE - this.rotation) / slice);
        if (peg !== lastPeg) {
          lastPeg = peg;
          audio.playTick(Math.pow(1 - t, 2.2));
          this.kickPointer();
        }
        this.draw();

        if (t < 1) return requestAnimationFrame(step);
        this.highlightIndex = winnerIndex;
        audio.playSpinWin();
        const from = this.rotation;
        const t1 = performance.now();
        const center2 = (n2) => {
          const k = Math.min(1, (n2 - t1) / 320);
          this.rotation = from + settle * (1 - Math.pow(1 - k, 3));
          this.draw();
          if (k < 1) return requestAnimationFrame(center2);
          this.spinning = false;
          resolve(this.items[winnerIndex]);
        };
        requestAnimationFrame(center2);
      };
      requestAnimationFrame(step);
    });
  }

  kickPointer() {
    if (!this.pointerEl) return;
    this.pointerEl.classList.add('is-ticking');
    clearTimeout(this._tickTimeout);
    this._tickTimeout = setTimeout(() => this.pointerEl.classList.remove('is-ticking'), 65);
  }

  draw() {
    const { ctx } = this;
    const size = this.canvas.width;
    const c = size / 2;
    const R = size * 0.492;
    const r = size * 0.462;
    ctx.clearRect(0, 0, size, size);

    ctx.beginPath();
    ctx.arc(c, c, R, 0, TWO_PI);
    ctx.fillStyle = INK;
    ctx.fill();

    const n = this.items.length;
    if (!n) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, TWO_PI);
      ctx.fillStyle = SLICES[1];
      ctx.fill();
      return;
    }

    const slice = TWO_PI / n;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(this.rotation);

    for (let i = 0; i < n; i++) {
      const win = i === this.highlightIndex;
      const dim = this.highlightIndex >= 0 && !win;
      const bg = sliceColor(i, n);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, i * slice, (i + 1) * slice);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();
      if (dim) { ctx.fillStyle = 'rgba(42,10,18,.62)'; ctx.fill(); }

      ctx.save();
      ctx.rotate(i * slice + slice / 2);
      const label = this.items[i].giverName || '';
      const len = Math.max(2, Array.from(label).length);
      // 字級受三件事限制：扇形寬度、半徑可用長度、上限
      let fs = Math.min(size * 0.12, (r * 0.62) / len, 2 * r * 0.66 * Math.tan(Math.min(slice / 2, 1.2)) * 0.62);
      fs = Math.max(fs, size * 0.022);
      ctx.font = `900 ${fs}px ${FONT}`;
      ctx.fillStyle = bg === INK || dim ? '#fff' : INK;
      ctx.globalAlpha = dim ? 0.55 : 1;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, r * 0.93, fs * 0.03);
      ctx.restore();
    }

    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.arc(Math.cos(i * slice) * ((R + r) / 2), Math.sin(i * slice) * ((R + r) / 2), size * 0.0095, 0, TWO_PI);
      ctx.fillStyle = '#fff';
      ctx.fill();
    }
    ctx.restore();
  }
}

export class ConfettiBurst {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.running = false;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** 從畫面左右下角往中間噴 */
  fire(count = 72, glyphs = '') {
    if (this.calm) return;
    const colors = ['#ffffff', '#e32a1c', '#ffc91f', INK, '#ff9fcb'];
    const chars = Array.from(glyphs || 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏ');
    for (let i = 0; i < count; i++) {
      const left = i % 2 === 0;
      const speed = (0.55 + Math.random() * 0.75) * Math.sqrt(this.height) * 0.95;
      const a = (left ? -1 : -2.14) + (Math.random() - 0.5) * 0.75;
      this.particles.push({
        x: left ? -20 : this.width + 20, y: this.height * 0.92,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        size: 16 + Math.random() * 38, rot: Math.random() * TWO_PI, vrot: (Math.random() - 0.5) * 0.2,
        color: colors[i % colors.length], ch: i % 3 ? chars[i % chars.length] : '', life: 1
      });
    }
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame((n) => this.loop(n));
    }
  }

  loop(now) {
    const { ctx } = this;
    const k = Math.min(3, (now - this.last) / 16.7 || 1);
    this.last = now;
    ctx.clearRect(0, 0, this.width, this.height);
    this.particles = this.particles.filter((p) => p.life > 0 && p.y < this.height + 80);
    for (const p of this.particles) {
      p.vy += 0.42 * k; p.vx *= 0.988 ** k;
      p.x += p.vx * k; p.y += p.vy * k; p.rot += p.vrot * k; p.life -= 0.0065 * k;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, p.life * 4);
      ctx.fillStyle = p.color;
      if (p.ch) {
        ctx.font = `900 ${p.size}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(p.ch, 0, p.size * 0.35);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.2, 0, TWO_PI);
        ctx.fill();
      }
      ctx.restore();
    }
    if (this.particles.length) requestAnimationFrame((n) => this.loop(n));
    else { this.running = false; ctx.clearRect(0, 0, this.width, this.height); }
  }
}
