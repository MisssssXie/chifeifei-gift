/** 首屏餵羊、猜題板、注音鍵盤與開團句子表單的互動 */
import { audio } from './audio.js';
import { tokenizeZhuyin } from './zhuyin.js';
import { sheepSvg } from './flock.js';

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 團員也看得到這些範例，所以只放沒人會真的許願的東西，免得有人的願望被猜中
const RIDDLES = [
  ['ㄍㄅㄉㄇ', '隔壁的貓', '會叫'],
  ['ㄎㄌㄏㄕ', '恐龍化石', '很老'],
  ['ㄐㄗㄊ', '金字塔', '埃及'],
  ['ㄌㄅㄉㄒ', '老闆的心', '難懂'],
  ['ㄏㄎㄇㄐ', '航空母艦', '很大'],
  ['ㄨㄒㄖ', '外星人', '你好'],
  ['ㄊㄎㄉㄊ', '太空電梯', '往上'],
  ['ㄩㄑㄊㄉ', '月球土地', '很遠']
];

const SCENES = {
  lobby: { theme: ['#e32a1c', '#141a4a'], shadow: '#5a0614' },
  p1: { theme: ['#ff9fcb', '#141a4a'], shadow: '#a01548' },
  p2: { theme: ['#ffc91f', '#141a4a'], shadow: '#a04a00' },
  p3: { theme: ['#e32a1c', '#141a4a'], shadow: '#5a0614' }
};
const dark = matchMedia('(prefers-color-scheme: dark)');

let sheep = null;
let base = 0.12;
let sceneKey = 'lobby';
let paused = false;
let inView = true;

const sync = () => sheep && (inView && !paused && !document.hidden ? sheep.play() : sheep.pause());

/** 依目前頁面換底色，並讓羊的胖瘦反映出題進度 */
export function setHero(key, fullness) {
  sceneKey = key;
  base = fullness;
  document.body.dataset.scene = key;
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => { m.content = SCENES[key].theme[i]; });
  sheep?.setBase(fullness);
  applyMood();
}
/** 3D 燈光跟著手機深淺色走；使用中切換也會即時反應 */
function applyMood() { sheep?.setMood(dark.matches, SCENES[sceneKey].shadow); }
dark.addEventListener('change', applyMood);

export function pauseHero(v) { paused = v; sync(); }
export const cheer = () => sheep?.cheer();

async function initSheep() {
  const mark = $('wordmark');
  const note = $('feedNote');
  let shown = -1;
  const paint = (f) => {
    const v = Math.round(f * 120) / 120;
    if (v === shown) return;
    shown = v;
    mark.style.setProperty('--fat', v);
  };
  // 沒有 WebGL 或繪圖資源被收回時：改放平面羊，隱藏餵食介面
  const flat = (on) => {
    document.querySelector('.hero-flat')?.remove();
    document.body.classList.toggle('no-3d', on);
    if (on) $('sheepCanvas').insertAdjacentHTML('afterend', `<div class="hero-flat">${sheepSvg('吃肥肥')}</div>`);
  };
  try {
    const { createSheepScene } = await import('./sheep.js');
    sheep = createSheepScene($('sheepCanvas'), {
      reduced,
      onFat: paint,
      onContext: (ok) => flat(!ok),
      onFeed(n) {
        audio.playChomp(n);
        $('feedCount').textContent = n;
        note.textContent = n < 3 ? '好吃，還要' : n < 6 ? '有點飽，但可以' : '快不行了';
      },
      onBurp() {
        audio.playBurp();
        note.textContent = '嗝～全吐出來了';
        $('feedCount').textContent = 0;
      }
    });
    setHero(sceneKey, base);
    new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync(); }).observe($('hero'));
    document.addEventListener('visibilitychange', sync);
    sync();
    $('feedBtn').addEventListener('click', () => sheep.feed());
  } catch (_) {
    flat(true);
    paint(0.7);
  }
}

/* ---------- 猜題板 ---------- */
function initGuess() {
  let i = 0;
  const board = $('guessBoard');
  const flipBtn = $('guessFlipBtn');
  const syncBtn = () => {
    const all = [...board.children].every((t) => t.classList.contains('is-open'));
    flipBtn.textContent = all ? '蓋回去' : '翻答案';
    return all;
  };
  const flip = (t, open, delay = 0) => setTimeout(() => {
    t.classList.toggle('is-open', open);
    t.setAttribute('aria-label', open ? t.dataset.c : `${t.dataset.z}，翻開`);
    if (open) audio.playStampDrop(0, [...board.children].indexOf(t));
    syncBtn();
  }, delay);
  const draw = () => {
    const [z, a, h] = RIDDLES[i];
    board.style.setProperty('--n', z.length);
    board.innerHTML = Array.from(z).map((s, k) =>
      `<button type="button" class="flip" data-z="${s}" data-c="${Array.from(a)[k]}" aria-label="${s}，翻開" style="--i:${k}"><span class="flip-in"><i>${s}</i><b>${Array.from(a)[k]}</b></span></button>`).join('');
    [...board.children].forEach((t) => t.addEventListener('click', () => flip(t, !t.classList.contains('is-open'))));
    $('guessHint').innerHTML = Array.from(h).map((c) => `<i>${c}</i>`).join('');
    syncBtn();
  };
  flipBtn.addEventListener('click', () => {
    const open = !syncBtn();
    [...board.children].forEach((t, k) => flip(t, open, k * 110));
  });
  $('guessNextBtn').addEventListener('click', () => { i = (i + 1) % RIDDLES.length; draw(); });
  draw();
}

/* ---------- 注音鍵盤 ---------- */
function initPad() {
  const pad = $('zhuyinPad');
  const input = $('zhuyinInput');
  let html = '';
  for (let c = 0x3105; c <= 0x3129; c++) html += `<button type="button" data-k="${String.fromCharCode(c)}">${String.fromCharCode(c)}</button>`;
  pad.innerHTML = html + '<button type="button" class="del" data-k="" aria-label="刪除一個注音">刪除</button>';
  pad.addEventListener('click', (e) => {
    const k = e.target.closest('button')?.dataset.k;
    if (k === undefined) return;
    input.value = k ? input.value + k : tokenizeZhuyin(input.value).slice(0, -1).join('');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/* ---------- 句子表單：輸入框寬度跟著字數長 ---------- */
export function fitBlanks() {
  const probe = document.createElement('span');
  probe.className = 'blank blank-probe';
  document.querySelector('.madlib').appendChild(probe);
  document.querySelectorAll('input.blank').forEach((el) => {
    probe.textContent = el.value || el.placeholder || '　';
    el.style.width = `${Math.ceil(probe.getBoundingClientRect().width) + 4}px`;
  });
  probe.remove();
}

/* ---------- 開場打字 ---------- */
/** 打字動畫播完（或使用者點一下、按任意鍵跳過）才 resolve；動畫本身在 CSS */
export function playIntro() {
  const el = $('loadingView');
  document.documentElement.classList.add('is-booting');
  return new Promise((done) => {
    el.addEventListener('pointerdown', done, { once: true });
    addEventListener('keydown', done, { once: true });
    const typing = el.getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().iterations !== Infinity);
    Promise.allSettled(typing.map((a) => a.finished)).then(() => setTimeout(done, 800));
  });
}

/* ---------- 往下滑時淡入 ---------- */
const FADE = ['.guess-head', '.guess-board', '.guess-foot', '.acts:not(.acts-s) .act > *', '.acts-s .act', '.meta > div',
  '.who-head', '.name-tile', '.env-head', '.env-scene', '.wall-head', '.wall-empty', '.wall-item',
  '#createTitle', '.madlib-note', '.madlib p', '.pen', '.excl', '#createRoomSubmitBtn', '.created > *'].join(',');
const faded = new WeakSet();
let fadeOn = false;
let waiting = [];
const fadeIO = new IntersectionObserver((es) => {
  es.filter((e) => e.isIntersecting).forEach((e, i) => {
    const el = e.target;
    fadeIO.unobserve(el);
    el.style.setProperty('--fd', `${Math.min(i, 7) * 0.075}s`);
    el.classList.add('in');
    const end = (ev) => {
      if (ev.target !== el || ev.animationName !== 'fx-rise') return;
      el.removeEventListener('animationend', end);
      el.classList.remove('fx', 'in');
      el.style.removeProperty('--fd');
    };
    el.addEventListener('animationend', end);
  });
}, { rootMargin: '0px 0px -7% 0px' });

/** 換場後呼叫：把還沒看過的區塊標成待淡入。每個區塊只淡入一次 */
export function markFades() {
  if (reduced) return;
  $('mainContent').querySelectorAll(FADE).forEach((el) => {
    if (faded.has(el)) return;
    faded.add(el);
    el.classList.add('fx');
    fadeOn ? fadeIO.observe(el) : waiting.push(el);
  });
}
/** 開場結束才開始觀察，免得在開場畫面底下就播完 */
export function startFades() {
  fadeOn = true;
  waiting.forEach((el) => fadeIO.observe(el));
  waiting = [];
}

export function initLobby() {
  initGuess();
  initPad();
  document.querySelectorAll('input.blank').forEach((el) => el.addEventListener('input', fitBlanks));
  addEventListener('resize', fitBlanks);
  document.fonts?.ready.then(fitBlanks);
  // 觸控裝置：三幕卡片捲到畫面中間時自動演一次
  const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('is-on', e.isIntersecting)), { rootMargin: '-38% 0px -38% 0px' });
  document.querySelectorAll('.act').forEach((a) => io.observe(a));
  $('heroCta').addEventListener('click', (e) => {
    e.preventDefault();
    const target = sceneKey === 'lobby' ? ($('createRoomCard').classList.contains('hidden') ? $('roomCreatedCard') : $('createRoomCard')) : ['revealedWallSection', 'envelopeStageCard', 'identityCard'].map($).find((el) => !el.classList.contains('hidden'));
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
  });
  $('heroEventSubtitle').addEventListener('click', (e) => {
    if (e.target.closest('.how-link')) $('acts').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
  });
  initSheep();
}
