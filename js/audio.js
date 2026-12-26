/**
 * 吃肥肥 丁未羊年 — 喜慶過年 Web Audio 合成音效 & 新春歡樂配樂引擎
 * 零外部音檔，純 Web Audio API 即時合成：
 *  - 新春喜氣五聲循環配樂（古箏撥弦 + 喜慶鐘琴 + 過年小鼓點）
 *  - 喜慶鞭炮霹靂啪啦 + 大鑼「鏜！」
 *  - 財神金幣叮噹響
 *  - 清脆木魚／竹板按鈕點擊聲
 *  - 俄羅斯輪盤喜氣鼓點滴答 + 過年歡呼五聲短樂句
 *  - 活字落印「大鼓＋逐字上升五聲音階」
 */

// 大調五聲音階（宮商角徵羽）：C5, D5, E5, G5, A5, C6, D6, E6
const PENTA_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

// 歡樂原創喜慶過年五聲旋律（活潑洋溢、喜氣洋洋節奏，每拍 240ms）
const FESTIVE_MELODY = [
  // [freq, beats] (0 = 休止符)
  [783.99, 1], [783.99, 0.5], [880.0, 0.5], [1046.5, 1], [880.0, 1],
  [783.99, 1], [659.25, 0.5], [783.99, 0.5], [587.33, 2],
  [659.25, 1], [659.25, 0.5], [783.99, 0.5], [880.0, 1], [783.99, 1],
  [659.25, 1], [587.33, 0.5], [659.25, 0.5], [523.25, 2],
  [1046.5, 1], [1046.5, 0.5], [880.0, 0.5], [783.99, 1], [880.0, 1],
  [1046.5, 0.5], [1174.66, 0.5], [1046.5, 1], [783.99, 2],
  [880.0, 1], [783.99, 0.5], [659.25, 0.5], [587.33, 1], [659.25, 1],
  [783.99, 1], [587.33, 0.5], [523.25, 0.5], [523.25, 2]
];

const MUTE_KEY = 'chifeifei_muted';
function readMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (_) { return false; }
}

class FestiveAudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = readMuted(); // 關過聲音的人，下次打開維持關閉
    this.bgmPlaying = false;
    this._bgmTimer = null;
    this._bgmStep = 0;
    this._noiseBuffer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state !== 'running' && !document.hidden) {
      this.ctx.resume().catch(() => {});
    }
    if (!this._noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sampleRate * 1.2, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._noiseBuffer = buf;
    }
    return this.ctx;
  }

  isMuted() {
    return this.muted;
  }

  /** 一顆喇叭管全部：音效和配樂一起開關 */
  toggleMute() {
    this.muted = !this.muted;
    try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch (_) {}
    if (this.muted) {
      this.stopBgm();
    } else {
      this.playSuccessChime(); // 馬上給一聲，知道真的開了
      this.startBgm();
    }
    return this.muted;
  }

  /**
   * 預設就播配樂。多數瀏覽器規定使用者碰過畫面才准出聲，
   * 所以先試一次，被擋就等第一次點擊或按鍵；離開分頁時暫停。
   */
  autoplay(isToggle) {
    if (!this.muted) this.startBgm();
    const events = ['pointerup', 'touchend', 'click', 'keydown'];
    const wake = (e) => {
      if (isToggle(e.target)) return; // 第一下就按喇叭是要關掉，別先響一聲
      if (this.muted) return;
      this.ensureContext();
      if (this.ctx?.state === 'running') events.forEach((n) => removeEventListener(n, wake, true));
    };
    events.forEach((n) => addEventListener(n, wake, true));
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend().catch(() => {});
      else if (!this.muted) this.ctx.resume().catch(() => {});
    });
  }

  startBgm() {
    const ctx = this.ensureContext();
    if (!ctx || this.bgmPlaying) return;
    this.bgmPlaying = true;
    this._bgmStep = 0;
    this._scheduleNextBgmNote();
  }

  stopBgm() {
    this.bgmPlaying = false;
    clearTimeout(this._bgmTimer);
    this._bgmTimer = null;
  }

  _scheduleNextBgmNote() {
    if (!this.bgmPlaying || this.muted) return;
    const ctx = this.ctx;
    // 還不准出聲或切到別的分頁：先等著，不然音符會全部擠在恢復的那一刻
    if (ctx.state !== 'running') {
      this._bgmTimer = setTimeout(() => this._scheduleNextBgmNote(), 200);
      return;
    }
    if (this._bgmStep === 0) this.playMiniGong(0.08); // 開場先敲一聲小鑼

    const [freq, beats] = FESTIVE_MELODY[this._bgmStep % FESTIVE_MELODY.length];
    const beatMs = 235;
    const now = ctx.currentTime;

    // 1. 主旋律：清脆喜氣古箏／鐘琴撥弦感
    if (freq > 0) {
      this._pluckNote(ctx, freq, now, 0.085, beats * (beatMs / 1000) * 1.25);
      // 高八度清亮泛音增加過年閃亮感
      this._pluckNote(ctx, freq * 2, now, 0.024, 0.18);
    }

    // 2. 喜慶過年節奏小鼓＆木魚（逢偶數步打低鼓，奇數步打清脆木魚）
    if (this._bgmStep % 2 === 0) {
      this._playFestiveDrum(ctx, now, 0.075, 138);
    } else {
      this._playWoodblock(ctx, now, 0.045, 920);
    }

    // 每 8 步點綴一聲柔和低音伴奏
    if (this._bgmStep % 4 === 0 && freq > 0) {
      this._pluckNote(ctx, freq / 2, now, 0.055, 0.55);
    }

    this._bgmStep++;
    this._bgmTimer = setTimeout(() => this._scheduleNextBgmNote(), beats * beatMs);
  }

  _pluckNote(ctx, freq, startTime, volume, duration) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0008, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + Math.max(0.12, duration));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + Math.max(0.15, duration) + 0.02);
  }

  _playFestiveDrum(ctx, startTime, volume = 0.16, startFreq = 165) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(58, startTime + 0.13);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.16);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + 0.18);
  }

  _playWoodblock(ctx, startTime, volume = 0.1, freq = 860) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, startTime + 0.045);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + 0.06);
  }

  /**
   * 可愛清脆木魚／鈴鐺按鈕互動音
   */
  playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._playWoodblock(ctx, now, 0.09, 980);
    this._pluckNote(ctx, 1318.51, now + 0.01, 0.035, 0.11);
  }

  /** 羊咬一口：短促悶響 + 隨口數上升的音 */
  playChomp(n = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._playWoodblock(ctx, now, 0.2, 420);
    this._playWoodblock(ctx, now + 0.09, 0.16, 340);
    this._pluckNote(ctx, PENTA_SCALE[(n - 1) % PENTA_SCALE.length], now + 0.05, 0.1, 0.3);
  }

  /** 吃太飽打嗝 */
  playBurp() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.linearRampToValueAtTime(128, now + 0.18);
    osc.frequency.linearRampToValueAtTime(66, now + 0.62);
    lfo.frequency.value = 27;
    depth.gain.value = 24;
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    lfo.connect(depth).connect(osc.frequency);
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now); lfo.start(now);
    osc.stop(now + 0.7); lfo.stop(now + 0.7);
  }

  /**
   * 喜慶小鑼「鏜！」（多重金屬泛音）
   */
  playMiniGong(volume = 0.14, delaySec = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = ctx.currentTime + delaySec;
    const partials = [220, 311, 466, 622, 830];

    partials.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.97, start + 1.1);

      const v = volume / (i + 1.15);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(v, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0006, start + 1.15);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.2);
    });
  }

  /**
   * 喜慶過年鞭炮「霹靂啪啦！」（多發清脆短爆裂聲）
   */
  playFirecrackers(bursts = 7, delaySec = 0) {
    const ctx = this.ensureContext();
    if (!ctx || !this._noiseBuffer) return;
    const base = ctx.currentTime + delaySec;

    for (let i = 0; i < bursts; i++) {
      const t = base + i * 0.055 + Math.random() * 0.025;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600 + Math.random() * 2200, t);
      filter.Q.setValueAtTime(1.4, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18 + Math.random() * 0.08, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  /**
   * 輪盤經過釘子時的喜慶鼓點＋清脆木魚滴答聲
   */
  playTick(speedRatio = 0.5) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freq = 760 + Math.min(1, Math.max(0, speedRatio)) * 420;
    this._playWoodblock(ctx, now, 0.14, freq);
    if (speedRatio < 0.35) {
      // 減速快停定時加上低沉喜慶小鼓，氣氛拉滿！
      this._playFestiveDrum(ctx, now, 0.11, 150);
    }
  }

  /**
   * 輪盤停定大獎音效：大鑼「鏜！」＋ 喜慶過年五聲歡呼短樂句！
   */
  playSpinWin() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playMiniGong(0.16, 0);
    this._playFestiveDrum(ctx, now, 0.2, 160);

    // 歡呼上行五聲：C5 - D5 - E5 - G5 - C6!
    const fanfare = [523.25, 587.33, 659.25, 783.99, 1046.5];
    fanfare.forEach((freq, idx) => {
      const t = now + 0.06 + idx * 0.075;
      this._pluckNote(ctx, freq, t, 0.15, idx === 4 ? 0.95 : 0.35);
      this._pluckNote(ctx, freq * 2, t, 0.045, 0.22);
    });
  }

  /**
   * 紅包／火漆印章破封：鞭炮霹靂啪啦 ＋ 喜慶大鑼 ＋ 財神金幣叮噹響！
   */
  playSealBreak() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playFirecrackers(8, 0);
    this.playMiniGong(0.18, 0.08);
    this._playFestiveDrum(ctx, now, 0.22, 180);

    // 財神金幣叮噹五聲高音
    const coins = [783.99, 880.0, 1046.5, 1318.51, 1567.98];
    coins.forEach((freq, idx) => {
      const t = now + 0.12 + idx * 0.06;
      this._pluckNote(ctx, freq, t, 0.13, 0.55);
    });
  }

  /**
   * 活字落印蓋章聲：大鼓「咚！」＋ 隨字序逐字上升五聲音階！
   */
  playStampDrop(delaySec = 0, charIndex = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = ctx.currentTime + delaySec;

    this._playFestiveDrum(ctx, start, 0.2, 195);
    const note = PENTA_SCALE[charIndex % PENTA_SCALE.length];
    this._pluckNote(ctx, note, start + 0.015, 0.16, 0.42);
    this._pluckNote(ctx, note * 2, start + 0.02, 0.05, 0.2);
  }

  /**
   * 喜慶金幣叮噹＋迎春三音（用於送出題目、開團成功、配對完成）
   */
  playSuccessChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      const t = now + i * 0.07;
      this._pluckNote(ctx, freq, t, 0.13, 0.48);
    });
  }
}

export const audio = new FestiveAudioEngine();
